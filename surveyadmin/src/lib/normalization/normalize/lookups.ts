import {
  CustomNormalizationDocument,
  EditionMetadata,
  Entity,
  QuestionTemplateOutput,
  SectionMetadata,
  SurveyMetadata,
} from "@devographics/types";
import type { EntityRule } from "./helpers";
import { getQuestionRules } from "./getQuestionRules";
import { getQuestionObject } from "../helpers/getQuestionObject";

/*

Lookup tables used while normalizing responses.

Each table is built the first time it's needed for a given array/object and
then reused for every following response. They're stored in WeakMaps keyed on
the source array/object, so passing in a new array (e.g. freshly fetched
entities) automatically builds a new table, and old tables get garbage-collected.

*/

const entitiesByIdCache = new WeakMap<Entity[], Map<string, Entity>>();

export const getEntitiesById = (entities: Entity[]) => {
  let entitiesById = entitiesByIdCache.get(entities);
  if (!entitiesById) {
    entitiesById = new Map();
    for (const entity of entities) {
      entitiesById.set(entity.id, entity);
    }
    entitiesByIdCache.set(entities, entitiesById);
  }
  return entitiesById;
};

const customNormalizationsCache = new WeakMap<
  CustomNormalizationDocument[],
  Map<string, CustomNormalizationDocument[]>
>();

/**
 * Get the custom normalizations for a single response and question
 */
export const getResponseCustomNormalizations = ({
  customNormalizations,
  responseId,
  questionId,
}: {
  customNormalizations: CustomNormalizationDocument[];
  responseId: string;
  questionId: string;
}) => {
  let byResponseId = customNormalizationsCache.get(customNormalizations);
  if (!byResponseId) {
    byResponseId = new Map();
    for (const customNormalization of customNormalizations) {
      const list = byResponseId.get(customNormalization.responseId) || [];
      list.push(customNormalization);
      byResponseId.set(customNormalization.responseId, list);
    }
    customNormalizationsCache.set(customNormalizations, byResponseId);
  }
  const responseCustomNormalizations = byResponseId.get(responseId) || [];
  return responseCustomNormalizations.filter(
    (c) => c.questionId === questionId
  );
};

const questionRulesCache = new WeakMap<
  EntityRule[],
  Map<string, EntityRule[]>
>();

/**
 * Same as getQuestionRules(), but only computed once per question
 */
export const getCachedQuestionRules = ({
  entityRules,
  questionObject,
  edition,
  verbose,
}: {
  entityRules: EntityRule[];
  questionObject: QuestionTemplateOutput;
  edition: EditionMetadata;
  verbose?: boolean;
}) => {
  let rulesByQuestion = questionRulesCache.get(entityRules);
  if (!rulesByQuestion) {
    rulesByQuestion = new Map();
    questionRulesCache.set(entityRules, rulesByQuestion);
  }
  const key = `${edition.id}__${questionObject.id}`;
  let rules = rulesByQuestion.get(key);
  if (!rules) {
    rules = getQuestionRules({ questionObject, entityRules, verbose });
    rulesByQuestion.set(key, rules);
  }
  return rules;
};

export interface EditionQuestionObject {
  section: SectionMetadata;
  questionObject: QuestionTemplateOutput;
}

const questionObjectsCache = new WeakMap<
  EditionMetadata,
  EditionQuestionObject[]
>();

/**
 * Get the question objects for every question of an edition,
 * only computed once per edition object
 */
export const getEditionQuestionObjects = ({
  survey,
  edition,
}: {
  survey: SurveyMetadata;
  edition: EditionMetadata;
}) => {
  let questionObjects = questionObjectsCache.get(edition);
  if (!questionObjects) {
    questionObjects = [];
    for (const section of edition.sections) {
      for (const question of section.questions) {
        const questionObject = getQuestionObject({
          survey,
          edition,
          section,
          question,
        });
        questionObjects.push({ section, questionObject });
      }
    }
    questionObjectsCache.set(edition, questionObjects);
  }
  return questionObjects;
};
