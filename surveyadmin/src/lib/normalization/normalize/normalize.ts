import {
  EditionMetadata,
  QuestionTemplateOutput,
  FullNormalizationToken,
} from "@devographics/types";
import { extractTokens } from "./extractTokens";
import { getCachedQuestionRules } from "./lookups";
import { EntityRule } from "./helpers";
import { logToFile } from "@devographics/debug";

/*

Normalize a string value

(Can be limited by tags)

*/
export const normalize = async ({
  values,
  questionObject,
  entityRules,
  edition,
  verbose,
  timestamp,
}: {
  values: any[];
  entityRules: EntityRule[];
  edition: EditionMetadata;
  questionObject: QuestionTemplateOutput;
  verbose?: boolean;
  timestamp: string;
}) => {
  const rules = getCachedQuestionRules({
    questionObject,
    entityRules,
    edition,
    verbose,
  });
  let allTokens: FullNormalizationToken[] = [];
  for (const value of values) {
    const tokens = await extractTokens({
      value,
      rules,
      edition,
      question: questionObject,
      verbose,
    });
    allTokens = [...allTokens, ...tokens];
  }
  return allTokens;
};
