import { phonemize as espeakPhonemize } from "phonemizer";

interface TextSection {
  readonly match: boolean;
  readonly text: string;
}

function splitText(text: string, regex: RegExp) {
  const result: TextSection[] = [];
  let previousIndex = 0;

  for (const match of text.matchAll(regex)) {
    const matchIndex = match.index;
    const [fullMatch = ""] = match;

    if (previousIndex < matchIndex) {
      result.push({
        match: false,
        text: text.slice(previousIndex, matchIndex),
      });
    }

    if (fullMatch.length > 0) {
      result.push({ match: true, text: fullMatch });
    }

    previousIndex = matchIndex + fullMatch.length;
  }

  if (previousIndex < text.length) {
    result.push({ match: false, text: text.slice(previousIndex) });
  }

  return result;
}

function splitNumber(match: string) {
  if (match.includes(".")) {
    return match;
  }

  if (match.includes(":")) {
    const [hours = 0, minutes = 0] = match.split(":").map(Number);

    if (minutes === 0) {
      return `${hours} o'clock`;
    }

    if (minutes < 10) {
      return `${hours} oh ${minutes}`;
    }

    return `${hours} ${minutes}`;
  }

  const year = Math.trunc(Number(match.slice(0, 4)));

  if (year < 1100 || year % 1000 < 10) {
    return match;
  }

  const left = match.slice(0, 2);
  const right = Math.trunc(Number(match.slice(2, 4)));
  const suffix = match.endsWith("s") ? "s" : "";

  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (right === 0) {
      return `${left} hundred${suffix}`;
    }

    if (right < 10) {
      return `${left} oh ${right}${suffix}`;
    }
  }

  return `${left} ${right}${suffix}`;
}

function flipMoney(match: string) {
  const bill = match.startsWith("$") ? "dollar" : "pound";
  const amount = match.slice(1);

  if (Number.isNaN(Number(amount))) {
    return `${amount} ${bill}s`;
  }

  if (!match.includes(".")) {
    const suffix = amount === "1" ? "" : "s";

    return `${amount} ${bill}${suffix}`;
  }

  const [whole = "0", fraction = ""] = amount.split(".");
  const cents = Math.trunc(Number(fraction.padEnd(2, "0")));
  let coin = "pence";

  if (bill === "dollar") {
    coin = cents === 1 ? "cent" : "cents";
  } else {
    coin = cents === 1 ? "penny" : "pence";
  }

  return `${whole} ${bill}${whole === "1" ? "" : "s"} and ${cents} ${coin}`;
}

function pointNumber(match: string) {
  const [whole = "", fraction = ""] = match.split(".");

  return `${whole} point ${fraction.split("").join(" ")}`;
}

function normalizeText(text: string) {
  return text
    .replaceAll(/[‘’]/gu, "'")
    .replaceAll("«", "“")
    .replaceAll("»", "”")
    .replaceAll(/[“”]/gu, '"')
    .replaceAll("(", "«")
    .replaceAll(")", "»")
    .replaceAll("、", ", ")
    .replaceAll("。", ". ")
    .replaceAll("！", "! ")
    .replaceAll("，", ", ")
    .replaceAll("：", ": ")
    .replaceAll("；", "; ")
    .replaceAll("？", "? ")
    .replaceAll(/[^\S \n]/gu, " ")
    .replaceAll(/ {2,}/gu, " ")
    .replaceAll(/(?<=\n) +(?=\n)/gu, "")
    .replaceAll(/\bD[Rr]\.(?= [A-Z])/gu, "Doctor")
    .replaceAll(/\b(?:Mr\.|MR\.(?= [A-Z]))/gu, "Mister")
    .replaceAll(/\b(?:Ms\.|MS\.(?= [A-Z]))/gu, "Miss")
    .replaceAll(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/gu, "Mrs")
    .replaceAll(/\betc\.(?! [A-Z])/giu, "etc")
    .replaceAll(/\b(?<y>y)eah?\b/giu, "$<y>e'a")
    .replaceAll(
      /\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/gu,
      splitNumber
    )
    .replaceAll(/(?<=\d),(?=\d)/gu, "")
    .replaceAll(
      /[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d{1,2}\b/giu,
      flipMoney
    )
    .replaceAll(/\d*\.\d+/gu, pointNumber)
    .replaceAll(/(?<=\d)-(?=\d)/gu, " to ")
    .replaceAll(/(?<=\d)S/gu, " S")
    .replaceAll(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/gu, "'S")
    .replaceAll(/(?<=X')S\b/gu, "s")
    .replaceAll(/(?:[A-Za-z]\.){2,} [a-z]/gu, (match) =>
      match.replaceAll(".", "-")
    )
    .replaceAll(/(?<=[A-Z])\.(?=[A-Z])/giu, "-")
    .trim();
}

function escapeRegExp(text: string) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const PUNCTUATION_PATTERN = new RegExp(
  `(\\s*[${escapeRegExp(';:,.!?¡¿—…"«»“”(){}[]')}]+\\s*)+`,
  "gu"
);

/** Kokoro text normalization and eSpeak phonemization, adapted from kokoro-js (Apache-2.0). */
export async function phonemizeKokoroText(
  text: string,
  language: "a" | "b" = "a",
  normalize = true
) {
  const normalizedText = normalize ? normalizeText(text) : text;
  const sections = splitText(normalizedText, PUNCTUATION_PATTERN);
  const espeakLanguage = language === "a" ? "en-us" : "en";

  const sectionPhonemes = await Promise.all(
    sections.map(async (section) => {
      if (section.match) {
        return section.text;
      }

      const phonemes = await espeakPhonemize(section.text, espeakLanguage);

      return phonemes.join(" ");
    })
  );

  const phonemes = sectionPhonemes.join("");

  let processed = phonemes
    .replaceAll("kəkˈoːɹoʊ", "kˈoʊkəɹoʊ")
    .replaceAll("kəkˈɔːɹəʊ", "kˈəʊkəɹəʊ")
    .replaceAll("ʲ", "j")
    .replaceAll("r", "ɹ")
    .replaceAll("x", "k")
    .replaceAll("ɬ", "l")
    .replaceAll(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/gu, " ")
    .replaceAll(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/gu, "z");

  if (language === "a") {
    processed = processed.replaceAll(/(?<=nˈaɪn)ti(?!ː)/gu, "di");
  }

  return processed.trim();
}
