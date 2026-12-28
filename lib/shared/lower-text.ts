/** A word written in capitals because it is an abbreviation: "BEP", "KDV’li". */
const ABBREVIATION = /^\p{Lu}{2,}(?:[’'].*)?$/u;

/** A name inside a sentence: "Yeni beslenme planı", but "Yeni BEP". */
const lowerText = (text: string): string =>
  text
    .split(" ")
    .map((word) =>
      ABBREVIATION.test(word) ? word : word.toLocaleLowerCase("tr-TR")
    )
    .join(" ");

export { lowerText };
