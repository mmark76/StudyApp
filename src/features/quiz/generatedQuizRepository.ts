import { studyDatabase, type StudyDatabase } from "../../infrastructure/database/studyDatabase";
import { GENERATED_QUIZZES_SETTING, parseGeneratedQuizzes, type GeneratedQuiz } from "./generatedQuiz";

export async function savedGeneratedQuizzes(database: StudyDatabase = studyDatabase): Promise<GeneratedQuiz[]> {
  const setting = await database.settings.get(GENERATED_QUIZZES_SETTING);
  return setting ? parseGeneratedQuizzes(setting.value) : [];
}

export async function saveGeneratedQuiz(deck: GeneratedQuiz, database: StudyDatabase = studyDatabase): Promise<void> {
  await database.transaction("rw", database.settings, async () => {
    const current = await savedGeneratedQuizzes(database);
    await database.settings.put({ key: GENERATED_QUIZZES_SETTING, value: parseGeneratedQuizzes([...current, deck]) });
  });
}
