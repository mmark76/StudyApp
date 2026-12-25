"""Read-only, user-initiated Moodle and HTTPS cloud file imports.

Remembered credentials are optionally protected by Windows DPAPI. Moodle tokens are sent only to
the selected site's official REST/file endpoints. Do not follow Moodle redirects.
"""
import base64
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import time
from email.message import Message
from urllib.parse import urlsplit, urlunsplit, urlencode, unquote, urljoin
from credential_vault import MoodleConnectionVault, CredentialVaultError

MAX_FILE = 50 * 1024 * 1024
MAX_JSON = 8 * 1024 * 1024
ALLOWED = re.compile(r"\.(pdf|docx|pptx|txt|md)$", re.I)


class ImportErrorSafe(Exception):
    pass


def https_url(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 8192 or any(ord(c) < 33 for c in value):
        raise ImportErrorSafe("Enter a valid HTTPS URL.")
    try:
        p = urlsplit(value)
        if p.scheme != "https" or not p.hostname or p.username or p.password or p.port not in (None, 443) or p.fragment:
            raise ValueError()
        if not p.hostname.isascii():
            raise ValueError()
        return p
    except ValueError:
        raise ImportErrorSafe("Only HTTPS public servers on port 443 are supported.") from None


def public_addresses(host):
    try:
        addresses = list(dict.fromkeys(x[4][0] for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)))
        if not addresses or any(not ipaddress.ip_address(a).is_global or ipaddress.ip_address(a).is_multicast or ipaddress.ip_address(a).is_reserved for a in addresses):
            raise ValueError()
        return addresses
    except (OSError, ValueError):
        raise ImportErrorSafe("The server must resolve to a public HTTPS address.") from None


class PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, address):
        super().__init__(host, 443, timeout=30, context=ssl.create_default_context())
        self.address = address

    def connect(self):
        raw = socket.create_connection((self.address, 443), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except Exception:
            raw.close()
            raise


def request(url, limit, form=None, redirects=0):
    """Pin each request to a validated public IP; verify TLS for the original hostname."""
    p = https_url(url)
    addresses = public_addresses(p.hostname)
    conn = PinnedHTTPS(p.hostname, addresses[0])
    try:
        path = urlunsplit(("", "", p.path or "/", p.query, ""))
        payload = urlencode(form).encode("ascii") if form is not None else None
        headers = {"Accept-Encoding": "identity", "User-Agent": "StudyApp-Local/1"}
        if payload is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        conn.request("POST" if payload is not None else "GET", path, body=payload, headers=headers)
        response = conn.getresponse()
        if response.status in (301, 302, 303, 307, 308) and redirects > 0 and form is None:
            location = response.getheader("Location")
            if not location:
                raise ImportErrorSafe("The download link redirected without a destination.")
            target = urljoin(url, location)
            conn.close()
            return request(target, limit, redirects=redirects - 1)
        if response.status != 200:
            raise ImportErrorSafe("The server refused the request or redirected to sign-in.")
        size = response.getheader("Content-Length")
        if size and int(size) > limit:
            raise ImportErrorSafe("The download exceeds the permitted size.")
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ImportErrorSafe("The download exceeds the permitted size.")
        return data, response.getheader("Content-Type") or "", response.getheader("Content-Disposition") or ""
    except ImportErrorSafe:
        raise
    except (OSError, ValueError, http.client.HTTPException):
        raise ImportErrorSafe("The secure connection or download failed.") from None
    finally:
        conn.close()


def site_url(value):
    p = https_url(value)
    if p.query or any(x in (".", "..") for x in unquote(p.path).split("/")):
        raise ImportErrorSafe("Use the Moodle site's base URL, not a login or course link.")
    return urlunsplit(("https", p.hostname, p.path.rstrip("/"), "", ""))


def remember_supported():
    return os.name == "nt"


def saved_credentials():
    if not remember_supported():
        raise ImportErrorSafe("Automatic Moodle connection is not available on this platform.")
    try:
        record = json.loads(MoodleConnectionVault().load())
        if not isinstance(record, dict) or set(record) != {"site", "token"}:
            raise ValueError()
        return credentials(record)
    except (CredentialVaultError, ValueError, UnicodeError, OSError):
        raise ImportErrorSafe("The saved Moodle connection is unavailable. Reconnect or forget it.") from None


def credentials(body):
    if body.get("useSaved") is True:
        site, token = saved_credentials()
        if "token" in body or site_url(body.get("site")) != site:
            raise ImportErrorSafe("The selected Moodle site does not match the saved connection.")
        return site, token
    site = site_url(body.get("site"))
    token = body.get("token")
    if not isinstance(token, str) or not 1 <= len(token) <= 512 or not re.fullmatch(r"[A-Za-z0-9._~-]+", token):
        raise ImportErrorSafe("A Moodle web-service token is required.")
    return site, token


def moodle_call(site, token, function, **params):
    data, _, _ = request(site + "/webservice/rest/server.php", MAX_JSON, {
        "wstoken": token, "wsfunction": function, "moodlewsrestformat": "json", **params
    })
    try:
        result = json.loads(data)
    except (ValueError, UnicodeError):
        raise ImportErrorSafe("Moodle did not return a valid API response.") from None
    if isinstance(result, dict) and ("exception" in result or "errorcode" in result):
        raise ImportErrorSafe("Moodle denied the request. Check the token and enabled web-service permissions.")
    return result


def positive_id(value):
    if type(value) is not int or not 0 < value <= 2**53 - 1:
        raise ImportErrorSafe("Invalid course selection.")
    return value


def file_endpoint(site, value):
    p = https_url(value)
    s = urlsplit(site)
    if p.hostname != s.hostname:
        raise ImportErrorSafe("The file is not hosted on the connected Moodle site.")
    prefix = s.path.rstrip("/")
    path = p.path
    for allowed in (prefix + "/webservice/pluginfile.php/", prefix + "/pluginfile.php/"):
        if path.startswith(allowed):
            tail = path[len(allowed):]
            decoded = unquote(tail)
            if not tail or any(x in (".", "..") for x in decoded.split("/")) or "\\" in decoded:
                break
            # Ignore all query parameters from untrusted Moodle metadata.
            return site + "/webservice/pluginfile.php/" + tail
    raise ImportErrorSafe("Only Moodle's own authorized file endpoint is supported.")


def course_files(site, token, course):
    result = moodle_call(site, token, "core_course_get_contents", courseid=course)
    if not isinstance(result, list):
        raise ImportErrorSafe("Moodle did not return course contents.")
    files = []
    for section in result:
        if not isinstance(section, dict):
            continue
        for module in section.get("modules", []) or []:
            if not isinstance(module, dict):
                continue
            for item in module.get("contents", []) or []:
                if not isinstance(item, dict) or item.get("type") != "file":
                    continue
                name = item.get("filename")
                size = item.get("filesize")
                if not isinstance(name, str) or not ALLOWED.search(name) or not isinstance(size, int) or not 0 < size <= MAX_FILE:
                    continue
                try:
                    url = file_endpoint(site, item.get("fileurl"))
                except ImportErrorSafe:
                    continue
                files.append({"name": name[:240], "size": size, "url": url, "module": str(module.get("name", ""))[:180]})
                if len(files) >= 1000:
                    return files
    return files


def file_result(data, mime, filename):
    filename = filename.replace("\\", "/").rsplit("/", 1)[-1].strip()
    if not filename or len(filename) > 240 or any(ord(c) < 32 for c in filename) or not ALLOWED.search(filename):
        raise ImportErrorSafe("Choose a PDF, DOCX, PPTX, TXT or MD download.")
    if not data or mime.lower().startswith(("text/html", "application/xhtml", "application/json")):
        raise ImportErrorSafe("The link did not return a study file. Use a direct download link.")
    return {"name": filename, "data": base64.b64encode(data).decode("ascii")}


def handle(action, body):
    if body.get("confirmed") is not True:
        raise ImportErrorSafe("Confirm the requested network operation first.")
    if action == "capability":
        if set(body) != {"confirmed"}:
            raise ImportErrorSafe("Invalid Moodle capability request.")
        if not remember_supported():
            return {"supported": False, "saved": False}
        try:
            return {"supported": True, "saved": MoodleConnectionVault().exists()}
        except (CredentialVaultError, OSError):
            raise ImportErrorSafe("The saved Moodle connection could not be checked.") from None
    if action == "forget":
        if set(body) != {"confirmed"}:
            raise ImportErrorSafe("Invalid Moodle disconnect request.")
        if remember_supported():
            try:
                MoodleConnectionVault().remove()
            except (CredentialVaultError, OSError):
                raise ImportErrorSafe("The saved Moodle connection could not be removed.") from None
        return {"saved": False}
    if action == "cloud":
        url = body.get("url")
        p = https_url(url)
        data, mime, disposition = request(url, MAX_FILE, redirects=3)
        message = Message()
        message["Content-Disposition"] = disposition
        name = message.get_filename() or unquote(p.path.rsplit("/", 1)[-1])
        return file_result(data, mime, name)
    if action == "resume":
        if set(body) != {"confirmed"}:
            raise ImportErrorSafe("Reconnect only to the saved Moodle site.")
        site, token = saved_credentials()
    else:
        site, token = credentials(body)
    if action in ("connect", "resume"):
        info = moodle_call(site, token, "core_webservice_get_site_info")
        if not isinstance(info, dict):
            raise ImportErrorSafe("Moodle did not confirm the connection.")
        user = positive_id(info.get("userid"))
        result = moodle_call(site, token, "core_enrol_get_users_courses", userid=user)
        if not isinstance(result, list):
            raise ImportErrorSafe("Moodle did not return your courses.")
        response = {"site": site, "courses": [{"id": c["id"], "name": str(c.get("fullname") or c.get("shortname") or "Course")[:200]}
                for c in result[:1000] if isinstance(c, dict) and type(c.get("id")) is int and c["id"] > 0]}
        if action == "resume":
            return {**response, "remembered": True}
        if body.get("remember") is True:
            if not remember_supported():
                raise ImportErrorSafe("Automatic Moodle connection is not available on this platform.")
            try:
                MoodleConnectionVault().store(json.dumps({"site": site, "token": token}, separators=(",", ":")))
            except (CredentialVaultError, OSError):
                raise ImportErrorSafe("The Moodle connection could not be saved securely. Try without automatic connection.") from None
            return {**response, "remembered": True}
        if body.get("remember") is False and remember_supported():
            try:
                MoodleConnectionVault().remove()
            except (CredentialVaultError, OSError):
                raise ImportErrorSafe("The previous saved Moodle connection could not be removed.") from None
        return response
    if action == "calendar":
        now = int(time.time())
        start, end = body.get("start"), body.get("end")
        if type(start) is not int or type(end) is not int or not now - 366 * 86400 <= start < end <= now + 366 * 86400 or end - start > 367 * 86400:
            raise ImportErrorSafe("Choose a calendar range within one year of today.")
        courses = body.get("courses")
        if not isinstance(courses, list) or len(courses) > 1000:
            raise ImportErrorSafe("Invalid calendar course selection.")
        params = {"options[timestart]": start, "options[timeend]": end, "options[ignorehidden]": 1,
                  "options[userevents]": 1, "options[siteevents]": 1}
        params.update({f"events[courseids][{i}]": positive_id(c) for i, c in enumerate(courses)})
        result = moodle_call(site, token, "core_calendar_get_calendar_events", **params)
        if not isinstance(result, dict) or not isinstance(result.get("events"), list):
            raise ImportErrorSafe("Moodle did not return calendar events.")
        if result.get("warnings") or len(result["events"]) > 3000:
            raise ImportErrorSafe("The calendar result is incomplete. Check your permissions or reduce the range.")
        return {"events": [{"id": e["id"], "title": str(e.get("name", "Event"))[:160], "start": e["timestart"]}
                            for e in result["events"] if isinstance(e, dict) and type(e.get("id")) is int
                            and type(e.get("timestart")) is int and start <= e["timestart"] < end and e.get("visible", 1)]}
    if action == "files":
        return {"files": course_files(site, token, positive_id(body.get("course")))}
    if action == "download":
        # Re-read the selected course to avoid fetching an arbitrary user-supplied path.
        files = course_files(site, token, positive_id(body.get("course")))
        selected = next((f for f in files if f["url"] == body.get("url") and f["name"] == body.get("name")), None)
        if not selected:
            raise ImportErrorSafe("The file is no longer available in this course.")
        data, mime, _ = request(selected["url"] + "?" + urlencode({"token": token, "forcedownload": 1}), MAX_FILE)
        return file_result(data, mime, selected["name"])
    raise ImportErrorSafe("Unknown import action.")
