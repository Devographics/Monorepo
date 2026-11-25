import { cleanupValue, getParentIds } from "../helpers";
import { normalize } from "../normalize";
import set from "lodash/set.js";
import unset from "lodash/unset.js";
import {
  NormalizationMetadata,
  NormalizationToken,
  DbSuffixes,
} from "@devographics/types";
import { prefixWithEditionId } from "@devographics/templates";
import {
  NO_MATCH,
  DISCARDED_ANSWER,
  CUSTOM_NORMALIZATION,
  AI_NORMALIZATION,
  IMPORTED_NORMALIZATION,
} from "@devographics/constants";
import compact from "lodash/compact";
import pick from "lodash/pick";
import uniq from "lodash/uniq";
import {
  FieldLogItem,
  SubfieldProcessFunction,
  SubfieldProcessProps,
  getQuestionPaths,
} from "../normalizeField";
import { QuestionTemplateOutput } from "@devographics/types";
import { getCustomNormalizationsCollection } from "@devographics/mongo";
import { getResponseCustomNormalizations } from "../lookups";

// TODO: do this better
// currently the textList template is the only one that supports multiple
// freeform values
const freeformArrayTemplates = ["textList"];

const convertToArray = ({
  questionObject,
  value,
}: {
  questionObject: QuestionTemplateOutput;
  value: string;
}) => {
  if (questionObject.allowOther && questionObject.autoSplitOther) {
    // this is a question with an "Other…" checkbox, assume
    // values are comma-separated
    return value.split(",");
  } else {
    // if not, assume there's only a single value
    // and return it as a single-item array
    return [value];
  }
};

export const freeform: SubfieldProcessFunction = async ({
  edition,
  response,
  normResp,
  questionObject,
  entities,
  entityRules,
  verbose,
  customNormalizations,
  timestamp,
}: SubfieldProcessProps) => {
  const logIfVerbose = (s) => {
    if (verbose) {
      console.log(s);
    }
  };

  const {
    disallowedTokenIds = [],
    disableRegexMatching,
    autoAddParentTokens,
  } = questionObject;

  const modifiedFields: FieldLogItem[] = [];

  const allAnswersCustomNormalizations = getResponseCustomNormalizations({
    customNormalizations,
    responseId: response._id,
    questionId: questionObject.id,
  });

  const { rawPaths, normPaths } = getQuestionPaths(questionObject);

  // if a field has a "freeform/other" path defined, we normalize its contents
  if (rawPaths.other) {
    const fieldPath = prefixWithEditionId(rawPaths?.other, edition.id);
    const freeformValue = response[fieldPath];
    if (freeformValue) {
      try {
        const valuesArray = freeformArrayTemplates.includes(
          questionObject.template,
        )
          ? freeformValue
          : (convertToArray({
              questionObject,
              value: freeformValue,
            }) as string[]);

        const valuesArrayClean = compact(
          valuesArray.map(cleanupValue),
        ) as string[];
        if (valuesArrayClean.length > 0) {
          // set(normResp, normPaths.raw!, freeformValue);

          let normalizedIds = [] as string[];
          let metadata = [] as NormalizationMetadata[];
          let i = 0;
          for (const raw of valuesArrayClean) {
            let tokens: NormalizationToken[] = [];

            if (!disableRegexMatching) {
              tokens = await normalize({
                values: [raw],
                entityRules,
                edition,
                questionObject,
                verbose,
                timestamp,
              });
            }

            const currentAnswerCustomNormalization =
              allAnswersCustomNormalizations.find(
                (norm) => norm.answerIndex === i,
              );

            // if custom norm. tokens have been defined, also add their id
            if (currentAnswerCustomNormalization) {
              const {
                customTokens: customTokensIds,
                aiTokens: aiTokensIds,
                importedTokens: importedTokensIds,
                disabledTokens: disabledTokensIds,
              } = currentAnswerCustomNormalization;

              if (customTokensIds) {
                logIfVerbose(`⛰️ Custom tokens: [${customTokensIds.join()}]`);
                const customTokens = customTokensIds
                  // only keep custom token that are not already included in regular norm. tokens
                  .filter((id) => !tokens.map((t) => t.id).includes(id))
                  .map((id) => ({
                    id,
                    pattern: CUSTOM_NORMALIZATION,
                  }));
                tokens = [...tokens, ...customTokens];
              }

              if (aiTokensIds) {
                logIfVerbose(`⛰️ AI tokens: [${aiTokensIds.join()}]`);
                const aiTokens = aiTokensIds
                  // only keep custom token that are not already included in regular norm. tokens
                  .filter((id) => !tokens.map((t) => t.id).includes(id))
                  .map((id) => ({
                    id,
                    pattern: AI_NORMALIZATION,
                  }));
                tokens = [...tokens, ...aiTokens];
              }

              if (importedTokensIds) {
                logIfVerbose(
                  `⛰️ Imported tokens: [${importedTokensIds.join()}]`,
                );
                const importedTokens = importedTokensIds
                  // only keep custom token that are not already included in regular norm. tokens
                  .filter((id) => !tokens.map((t) => t.id).includes(id))
                  .map((id) => ({
                    id,
                    pattern: IMPORTED_NORMALIZATION,
                  }));
                tokens = [...tokens, ...importedTokens];
              }

              if (disabledTokensIds) {
                logIfVerbose(
                  `⛰️ Disabled tokens: [${disabledTokensIds.join()}]`,
                );
                // if some tokens are disabled, remove them
                tokens = tokens.filter(
                  (t) => !disabledTokensIds.includes(t.id),
                );
              }

              if (disallowedTokenIds) {
                logIfVerbose(
                  `⛰️ Disallowed tokens: [${disallowedTokenIds.join()}]`,
                );
                // if some tokens are disallowed, remove them
                tokens = tokens.filter(
                  (t) => !disallowedTokenIds.includes(t.id),
                );
              }
            }

            logIfVerbose(
              `⛰️ processFreeformField: ${fieldPath}/other/${i}: “${raw}” -> [${
                tokens.length > 0 ? tokens.map((t) => t.id).join() : "🚫"
              }]`,
            );

            const item = { raw } as NormalizationMetadata;
            if (tokens.length > 0) {
              item.tokens = tokens.map((t) => pick(t, ["id", "pattern"]));

              // keep track here of which parent token is added
              // due to which specific answer
              if (autoAddParentTokens) {
                const tokenIds = tokens.map((t) => t.id);
                const parentTokenIds = getParentIds(tokenIds, entities).filter(
                  (id) => !disallowedTokenIds.includes(id),
                );
                item.parentTokens = parentTokenIds.map((id) => ({ id }));
              }

              // only add token ids that are not already in the normalizedIds array
              // and also exclude "DISCARDED_ANSWER" special tokens
              const normalizedIdsToAdd = tokens
                .map((t) => t.id)
                .filter((id) => id !== DISCARDED_ANSWER)
                .filter((id) => !normalizedIds.includes(id));

              normalizedIds = [...normalizedIds, ...normalizedIdsToAdd];
            } else {
              normalizedIds.push(NO_MATCH);
            }
            metadata.push(item);

            i++;
          }

          // if we only need one token, only keep the first one
          if (questionObject.matchType === "single") {
            normalizedIds = normalizedIds.slice(0, 1);
          }

          /*
          Auto-add parent tokens, e.g.
        
            ['safari', 'subgrid'] =>
            ['apple', 'interop_issues', 'grid', 'css_layout_issues']

            Note: make sure to remove disallowed tokens from the list
          */
          if (autoAddParentTokens) {
            const parentIds = getParentIds(normalizedIds, entities);
            normalizedIds = uniq([...normalizedIds, ...parentIds]).filter(
              (id) => !disallowedTokenIds.includes(id),
            );
          }

          // modify normalized response object
          set(normResp, normPaths.metadata!, metadata);
          set(normResp, normPaths.other!, normalizedIds);

          // keep trace of fields that were normalized
          modifiedFields.push({
            questionId: questionObject.id,
            fieldPath,
            value: normalizedIds,
            metadata,
          });

          return { normResp, modifiedFields };
        } else {
          // every answer was an ignored value ("None", "n/a", etc.): clear the normalized
          // fields, otherwise the raw values copied over by the "response" subfield (same
          // path for textList questions) or left by a previous normalization would remain
          unset(normResp, normPaths.other!);
          unset(normResp, normPaths.metadata!);
          return { normResp, modifiedFields };
        }
      } catch (error) {
        console.warn(error);
        set(normResp, normPaths.error!, error.message);
        return { normResp, isError: true };
      }
    }
  }
};
