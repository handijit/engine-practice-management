import { ProgramRefusalError } from "@handijitcom/app-kit";
import { useRef } from "react";

/**
 * Runs a write that may be refused with a question (`details.accept`): it is shown with how to say
 * yes, and the same input sent once more is that yes. Another input is asked again.
 */
const useAsked = (): (<Result>(
  input: object,
  write: (input: object) => Promise<Result>
) => Promise<Result>) => {
  const answered = useRef<{ key: string; words: readonly string[] }>({
    key: "",
    words: [],
  });
  return async (input, write) => {
    const key = JSON.stringify(input);
    const words = answered.current.key === key ? answered.current.words : [];
    try {
      return await write(
        words.length === 0 ? input : { ...input, accept: words }
      );
    } catch (refusal) {
      if (!(refusal instanceof ProgramRefusalError)) throw refusal;
      const { code, details, fields, message } = refusal;
      const word = details["accept"];
      if (typeof word !== "string") throw refusal;
      answered.current = { key, words: [...words, word] };
      throw new ProgramRefusalError({
        ok: false,
        code,
        message: `${message} Evet ise düğmeye yeniden basın.`,
        fields: [...fields],
        details,
      });
    }
  };
};

export { useAsked };
