import { describe, expect, test } from 'vitest'
import {
    asWholeQuestionVariable,
    applyCorrelationRules,
    computePairStats,
    encodeCardinality,
    encodeMultiValueQuestion,
    encodeQuestion,
    expandOptions,
    filterCorrelations,
    getCorrelationDirection,
    getCorrelationQuestions,
    getCorrelationStrength,
    isBlockedPair,
    isNonAnswerPair,
    isSameItemPair,
    isNormalizationArtifact,
    putQuestionFirst,
    splitEditionCorrelations,
    splitQuestionCorrelations
} from './correlations_calculations'
import { CORRELATION_STRENGTHS } from './correlations_calculations'
import type {
    CorrelationItem,
    CorrelationStrength,
    EncodedQuestion
} from './correlations_calculations'
import {
    CORRELATION_STRENGTH_BANDS,
    OPTION_CORRELATIONS_LIMIT,
    SAME_ID_EXEMPT_OPTION_IDS
} from './correlations_constants'
import type { EditionApiObject, QuestionApiObject } from '../types/surveys'

describe('computePairStats', () => {
    test('perfect positive association', () => {
        // prettier-ignore
        const table = new Int32Array([
            50, 0,
            0, 50
        ])
        const { n, correlation } = computePairStats(table, 2, 2)
        expect(n).toBe(100)
        expect(correlation).toBeCloseTo(1, 5)
    })

    test('perfect negative association', () => {
        // prettier-ignore
        const table = new Int32Array([
            0, 50,
            50, 0
        ])
        const { correlation } = computePairStats(table, 2, 2)
        expect(correlation).toBeCloseTo(-1, 5)
    })

    test('independence yields zero correlation', () => {
        // prettier-ignore
        const table = new Int32Array([
            25, 25,
            25, 25
        ])
        const { correlation } = computePairStats(table, 2, 2)
        expect(correlation).toBe(0)
    })

    test('known 2x2 table value', () => {
        // prettier-ignore
        const table = new Int32Array([
            30, 10,
            10, 30
        ])
        const { correlation } = computePairStats(table, 2, 2)
        expect(correlation).toBeCloseTo(0.5, 5)
    })

    test('empty categories are ignored', () => {
        // middle row never chosen: behaves like the 2x2 case above
        // prettier-ignore
        const table = new Int32Array([
            30, 10,
            0, 0,
            10, 30
        ])
        const { correlation } = computePairStats(table, 3, 2)
        expect(correlation).toBeCloseTo(0.5, 5)
    })

    test('degenerate table (single observed category) yields zero', () => {
        // prettier-ignore
        const table = new Int32Array([
            40, 60,
            0, 0
        ])
        const { n, correlation } = computePairStats(table, 2, 2)
        expect(n).toBe(100)
        expect(correlation).toBe(0)
    })
})

const makeQuestion = (fields: any): QuestionApiObject =>
    ({
        id: 'q1',
        surveyId: 'test_survey',
        normPaths: { response: 'section.q1.choices' },
        ...fields
    } as QuestionApiObject)

const makeDocs = (values: any[]) => values.map(value => ({ section: { q1: { choices: value } } }))

describe('encodeQuestion', () => {
    test('encodes option values by option order and skips invalid values', () => {
        const question = makeQuestion({
            options: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }],
            optionsAreSequential: true
        })
        const docs = makeDocs([
            'low',
            'medium',
            'high',
            'no_answer',
            null,
            'not_an_option',
            ['medium'], // single-element arrays unwrap
            ['low', 'high'] // multi-element arrays are treated as unanswered
        ])
        const encoded = encodeQuestion(question, docs)
        expect(encoded).not.toBeNull()
        expect(Array.from(encoded!.codes)).toEqual([0, 1, 2, -1, -1, -1, 1, -1])
        expect(encoded!.cardinality).toBe(3)
        expect(encoded!.isOrdinal).toBe(true)
    })

    test('numeric values match numeric option ids', () => {
        const question = makeQuestion({
            options: [{ id: 1 }, { id: 2 }, { id: 3 }],
            optionsAreNumeric: true
        })
        const docs = makeDocs([1, '2', 3])
        const encoded = encodeQuestion(question, docs)
        expect(Array.from(encoded!.codes)).toEqual([0, 1, 2])
    })

    test('builds value map from data when question has no options', () => {
        const question = makeQuestion({})
        const docs = makeDocs(['a', 'b', 'a', 'c'])
        const encoded = encodeQuestion(question, docs)
        expect(Array.from(encoded!.codes)).toEqual([0, 1, 0, 2])
        expect(encoded!.cardinality).toBe(3)
        expect(encoded!.isOrdinal).toBe(false)
    })

    test('returns null when a single value is observed', () => {
        const question = makeQuestion({
            options: [{ id: 'yes' }, { id: 'no' }]
        })
        const docs = makeDocs(['yes', 'yes', 'yes'])
        expect(encodeQuestion(question, docs)).toBeNull()
    })

    test('a numeric question with no options is ordinal, ordered by value', () => {
        // the `years` template supplies display groups, not options, so the
        // order has to come from the answers themselves
        const question = makeQuestion({ optionsAreNumeric: true })
        const docs = makeDocs([10, 2, 2, 30, 0.5, 10, 2])
        const encoded = encodeQuestion(question, docs)!
        expect(encoded.isOrdinal).toBe(true)
        // numeric order, not frequency order (2 is the most common answer)
        expect(encoded.values).toEqual(['0.5', '2', '10', '30'])
        // ...so the codes are ranks
        expect(Array.from(encoded.codes)).toEqual([2, 1, 1, 3, 0, 2, 1])
    })

    test('a non-numeric question with no options stays unordered', () => {
        const question = makeQuestion({})
        const docs = makeDocs(['b', 'a', 'a'])
        const encoded = encodeQuestion(question, docs)!
        expect(encoded.isOrdinal).toBe(false)
        // frequency order
        expect(encoded.values).toEqual(['a', 'b'])
    })

    test('keeps the most common values when there are more than the cap', () => {
        const question = makeQuestion({})
        // 40 distinct values; the first three are answered more than once
        const docs = makeDocs([
            ...Array.from({ length: 40 }, (_, i) => `value_${i}`),
            'value_0',
            'value_0',
            'value_1',
            'value_2'
        ])
        const encoded = encodeQuestion(question, docs, 3)!
        expect(encoded.values).toEqual(['value_0', 'value_1', 'value_2'])
        expect(encoded.cardinality).toBe(3)
        // values outside the kept set are treated as unanswered
        expect(Array.from(encoded.codes.slice(0, 4))).toEqual([0, 1, 2, -1])
    })

    test('an ordinal question is dropped rather than truncated, to preserve ranks', () => {
        const question = makeQuestion({
            optionsAreSequential: true,
            options: Array.from({ length: 5 }, (_, i) => ({ id: `band_${i}` }))
        })
        const docs = makeDocs(['band_0', 'band_1', 'band_2'])
        expect(encodeQuestion(question, docs, 3)).toBeNull()
    })
})

describe('asWholeQuestionVariable', () => {
    // salary-style scale with `na` declared last, as in yearly_salary_v2
    const salary = makeQuestion({
        options: [{ id: 'low' }, { id: 'mid' }, { id: 'high' }, { id: 'na' }],
        optionsAreSequential: true
    })

    test('na is unanswered on the scale, but keeps its own answer variable', () => {
        const docs = makeDocs(['low', 'mid', 'high', 'na', 'high'])
        const encoded = encodeQuestion(salary, docs)!
        const whole = asWholeQuestionVariable(encoded)!
        expect(Array.from(whole.codes)).toEqual([0, 1, 2, -1, 2])
        // the original encoding is untouched, so expansion still sees na
        expect(Array.from(encoded.codes)).toEqual([0, 1, 2, 3, 2])
        const na = expandOptions(encoded, 1).find(e => e.optionId === 'na')!
        expect(Array.from(na.codes)).toEqual([0, 0, 0, 1, 0])
    })

    test('declining to answer no longer ranks above the top band', () => {
        // a perfect trend among real answers, plus two people who declined to
        // give their salary and sit at the bottom of the other scale
        const docs = makeDocs(['low', 'low', 'mid', 'mid', 'high', 'high', 'na', 'na'])
        const other = [0, 0, 1, 1, 2, 2, 0, 0]
        const correlate = (e: ReturnType<typeof encodeQuestion>) => {
            const table = new Int32Array(e!.cardinality * 3)
            e!.codes.forEach((code, i) => code >= 0 && table[code * 3 + other[i]]++)
            return computePairStats(table, e!.cardinality, 3).correlation
        }
        const encoded = encodeQuestion(salary, docs)!
        expect(correlate(asWholeQuestionVariable(encoded))).toBeCloseTo(1)
        // what the bug produced: na read as the highest band
        expect(correlate(encoded)).toBeLessThan(0.5)
    })

    test('questions without na pass through unchanged', () => {
        const scale = makeQuestion({
            options: [{ id: 'low' }, { id: 'high' }],
            optionsAreSequential: true
        })
        const encoded = encodeQuestion(scale, makeDocs(['low', 'high']))!
        expect(asWholeQuestionVariable(encoded)).toBe(encoded)
    })

    test('dropped when na leaves fewer than two values on the scale', () => {
        const encoded = encodeQuestion(salary, makeDocs(['low', 'na', 'na']))!
        expect(asWholeQuestionVariable(encoded)).toBeNull()
    })
})

describe('experience scale (never heard < heard < used)', () => {
    const question = makeQuestion({
        options: [{ id: 'never_heard' }, { id: 'heard' }, { id: 'used' }],
        optionsAreSequential: true
    })

    test('is one ordered variable, ranked in declared order', () => {
        const docs = makeDocs(['used', 'never_heard', 'heard', 'used'])
        const encoded = encodeQuestion(question, docs)!
        expect(encoded.isOrdinal).toBe(true)
        expect(encoded.values).toEqual(['never_heard', 'heard', 'used'])
        expect(Array.from(encoded.codes)).toEqual([2, 0, 1, 2])
    })
})

describe('encodeMultiValueQuestion', () => {
    test('expands options into binary selected/not-selected variables', () => {
        const question = makeQuestion({
            allowMultiple: true,
            options: [{ id: 'zelda' }, { id: 'mario' }, { id: 'doom' }]
        })
        const docs = makeDocs([
            ['zelda', 'doom'],
            ['mario'],
            null, // did not answer
            ['zelda', 'unknown_game'] // unknown values still count as answering
        ])
        const encoded = encodeMultiValueQuestion(question, docs, 1)
        // answers come from the data, most common first — so an "other…" answer
        // like unknown_game takes part alongside the predefined ones
        expect(encoded.map(e => e.optionId)).toEqual(['zelda', 'doom', 'mario', 'unknown_game'])
        const byOption = Object.fromEntries(encoded.map(e => [e.optionId, Array.from(e.codes)]))
        expect(byOption.zelda).toEqual([1, 0, -1, 1])
        expect(byOption.mario).toEqual([0, 1, -1, 0])
        expect(byOption.doom).toEqual([1, 0, -1, 0])
        expect(encoded.every(e => e.isOrdinal && e.cardinality === 2)).toBe(true)
    })

    test('reads values from all normalized paths (response + other)', () => {
        const question = makeQuestion({
            allowMultiple: true,
            normPaths: { response: 'section.q1.choices', other: 'section.q1.others.normalized' },
            options: [{ id: 'predefined' }, { id: 'freeform' }]
        })
        const docs = [
            { section: { q1: { choices: ['predefined'], others: { normalized: ['freeform'] } } } },
            { section: { q1: { choices: ['predefined'] } } },
            { section: { q1: { others: { normalized: ['freeform'] } } } }
        ]
        const encoded = encodeMultiValueQuestion(question, docs, 1)
        const byOption = Object.fromEntries(encoded.map(e => [e.optionId, Array.from(e.codes)]))
        expect(byOption.predefined).toEqual([1, 1, 0])
        expect(byOption.freeform).toEqual([1, 0, 1])
    })

    test('ignores declared options nobody selected', () => {
        const question = makeQuestion({
            allowMultiple: true,
            options: [{ id: 'popular' }, { id: 'never_picked' }]
        })
        const docs = makeDocs([['popular'], ['popular'], ['some_unknown_game']])
        const encoded = encodeMultiValueQuestion(question, docs, 1)
        const ids = encoded.map(e => e.optionId)
        expect(ids).not.toContain('never_picked')
        expect(ids).toContain('popular')
    })

    test('works with no declared options at all', () => {
        const question = makeQuestion({ allowMultiple: true })
        const docs = makeDocs([['a'], ['b']])
        expect(encodeMultiValueQuestion(question, docs, 1).map(e => e.optionId)).toEqual(['a', 'b'])
    })

    test('returns nothing when the question has no normalized paths', () => {
        const question = makeQuestion({ allowMultiple: true, normPaths: {} })
        expect(encodeMultiValueQuestion(question, makeDocs([['a'], ['b']]), 1)).toEqual([])
    })

    test('drops options below the minimum selections threshold', () => {
        const question = makeQuestion({
            allowMultiple: true,
            options: [{ id: 'common' }, { id: 'rare' }]
        })
        const docs = makeDocs([
            ...Array.from({ length: 5 }, () => ['common']),
            ...Array.from({ length: 5 }, () => ['rare', 'common']),
            ...Array.from({ length: 6 }, () => ['unknown'])
        ])
        // 'rare' only has 5 selections, below the threshold of 6
        // ('common' has 10 selections and 6 non-selections, so it stays)
        const encoded = encodeMultiValueQuestion(question, docs, 6)
        const ids = encoded.map(e => e.optionId)
        expect(ids).not.toContain('rare')
        expect(ids).toContain('common')
    })
})

describe('encodeCardinality', () => {
    const question = makeQuestion({
        allowMultiple: true,
        options: [{ id: 'burnout' }, { id: 'ageism' }, { id: 'sexism' }, { id: 'na' }]
    })

    test('encodes how many distinct answers each respondent selected, as ranks', () => {
        const docs = makeDocs([
            ['burnout', 'ageism', 'sexism'], // 3
            ['burnout'], // 1
            ['burnout', 'ageism'], // 2
            ['ageism'] // 1
        ])
        const encoded = encodeCardinality(question, docs)!
        // values are the observed counts in numeric order, so the codes are ranks
        expect(encoded.values).toEqual(['1', '2', '3'])
        expect(Array.from(encoded.codes)).toEqual([2, 0, 1, 0])
        expect(encoded.isOrdinal).toBe(true)
        expect(encoded.kind).toBe('cardinality')
        expect(encoded.cardinality).toBe(3)
    })

    test('an na-only answer counts as zero rather than as unanswered', () => {
        const docs = makeDocs([
            ['na'], // deliberately reported no issues: a real 0
            ['burnout'],
            ['burnout', 'ageism'],
            null // no answer at all
        ])
        const encoded = encodeCardinality(question, docs)!
        expect(encoded.values).toEqual(['0', '1', '2'])
        expect(Array.from(encoded.codes)).toEqual([0, 1, 2, -1])
    })

    test('na alongside real answers does not inflate the count', () => {
        const docs = makeDocs([
            ['na', 'burnout'],
            ['burnout', 'ageism']
        ])
        const encoded = encodeCardinality(question, docs)!
        expect(encoded.values).toEqual(['1', '2'])
    })

    test('counts distinct answers when a value arrives from two paths', () => {
        const multiPath = makeQuestion({
            allowMultiple: true,
            normPaths: { response: 'section.q1.choices', other: 'section.q1.others.normalized' }
        })
        const docs = [
            // "burnout" appears twice but is one answer; "other_issue" adds a second
            {
                section: {
                    q1: {
                        choices: ['burnout'],
                        others: { normalized: ['burnout', 'other_issue'] }
                    }
                }
            },
            { section: { q1: { choices: ['burnout'] } } }
        ]
        const encoded = encodeCardinality(multiPath, docs)!
        expect(encoded.values).toEqual(['1', '2'])
        expect(Array.from(encoded.codes)).toEqual([1, 0])
    })

    test('returns null when every respondent selected the same number of answers', () => {
        const docs = makeDocs([['burnout'], ['ageism'], ['sexism']])
        expect(encodeCardinality(question, docs)).toBeNull()
    })

    test('returns null for a question with no multi-value paths', () => {
        const noPaths = makeQuestion({ normPaths: {} })
        expect(encodeCardinality(noPaths, makeDocs([['a', 'b'], ['a']]))).toBeNull()
    })
})

describe('expandOptions with groups', () => {
    const question = () =>
        makeQuestion({
            optionsAreNumeric: true,
            groups: [
                { id: 'range_0_4', lowerBound: 0, upperBound: 5 },
                { id: 'range_5_9', lowerBound: 5, upperBound: 10 },
                { id: 'range_over_10', lowerBound: 10 }
            ]
        })

    test('expands by group so ids match the chart buckets', () => {
        const docs = makeDocs([2, 7, 30, 4, null])
        const encoded = encodeQuestion(question(), docs)!
        const expanded = expandOptions(encoded, 1)
        expect(expanded.map(e => e.optionId)).toEqual(['range_0_4', 'range_5_9', 'range_over_10'])
        const byId = Object.fromEntries(expanded.map(e => [e.optionId, Array.from(e.codes)]))
        // bounds are inclusive-lower, exclusive-upper: 4 lands in range_0_4
        expect(byId.range_0_4).toEqual([1, 0, 0, 1, -1])
        expect(byId.range_5_9).toEqual([0, 1, 0, 0, -1])
        expect(byId.range_over_10).toEqual([0, 0, 1, 0, -1])
    })

    test('the whole question stays an ungrouped ordinal scale', () => {
        const encoded = encodeQuestion(question(), makeDocs([2, 7, 30]))!
        // raw values give finer ranks for the trend than the groups would
        expect(encoded.isOrdinal).toBe(true)
        expect(encoded.values).toEqual(['2', '7', '30'])
    })
})

describe('expandOptions', () => {
    test('expands a categorical question into one-vs-rest binary variables', () => {
        const question = makeQuestion({
            options: [{ id: 'woman' }, { id: 'man' }, { id: 'non_binary' }]
        })
        const docs = makeDocs(['woman', 'man', 'non_binary', 'man', null])
        const encoded = encodeQuestion(question, docs)!
        const expanded = expandOptions(encoded, 1)
        // non-ordinal values are indexed by frequency, so "man" (answered twice)
        // comes first regardless of the declared option order
        expect(expanded.map(e => e.optionId)).toEqual(['man', 'woman', 'non_binary'])
        const byOption = Object.fromEntries(expanded.map(e => [e.optionId, Array.from(e.codes)]))
        expect(byOption.woman).toEqual([1, 0, 0, 0, -1])
        expect(byOption.man).toEqual([0, 1, 0, 1, -1])
        expect(byOption.non_binary).toEqual([0, 0, 1, 0, -1])
        // binary variables are ordinal so pairs with them get a signed spearman
        expect(expanded.every(e => e.isOrdinal && e.cardinality === 2)).toBe(true)
    })

    test('expands ordinal questions too, so band-specific patterns can surface', () => {
        const question = makeQuestion({
            options: [{ id: 'low' }, { id: 'mid' }, { id: 'high' }],
            optionsAreSequential: true
        })
        const encoded = encodeQuestion(question, makeDocs(['low', 'mid', 'high', 'mid']))!
        const expanded = expandOptions(encoded, 1)
        expect(expanded.map(e => e.optionId)).toEqual(['low', 'mid', 'high'])
        // the middle band is the case a monotonic scale correlation cannot see
        const mid = expanded.find(e => e.optionId === 'mid')!
        expect(Array.from(mid.codes)).toEqual([0, 1, 0, 1])
    })

    test('drops options below the minimum selections threshold', () => {
        const question = makeQuestion({
            options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
        })
        // 'c' is only picked once, below the threshold of 2
        const docs = makeDocs(['a', 'a', 'b', 'b', 'c'])
        const encoded = encodeQuestion(question, docs)!
        const expanded = expandOptions(encoded, 2)
        expect(expanded.map(e => e.optionId)).toEqual(['a', 'b'])
    })
})

describe('filterCorrelations', () => {
    const item = (strength: string, correlation = 0.5) =>
        ({ strength, correlation } as CorrelationItem)

    test('keeps moderate and stronger by default', () => {
        const items = [
            item('very_strong'),
            item('weak'),
            item('strong'),
            item('moderate'),
            item('weak')
        ]
        expect(filterCorrelations(items).map(i => i.strength)).toEqual([
            'very_strong',
            'strong',
            'moderate'
        ])
    })

    test('honours a custom minimum strength', () => {
        const items = [item('very_strong'), item('strong'), item('moderate'), item('weak')]
        expect(filterCorrelations(items, { minStrength: 'strong' }).map(i => i.strength)).toEqual([
            'very_strong',
            'strong'
        ])
        expect(filterCorrelations(items, { minStrength: 'weak' })).toHaveLength(4)
    })

    test('applies the limit after filtering', () => {
        const items = [item('strong'), item('weak'), item('strong'), item('strong')]
        // the weak item must not consume one of the two slots
        const filtered = filterCorrelations(items, { limit: 2 })
        expect(filtered).toHaveLength(2)
        expect(filtered.every(i => i.strength === 'strong')).toBe(true)
    })

    test('returns nothing when everything is too weak', () => {
        expect(filterCorrelations([item('weak'), item('weak')])).toEqual([])
    })
})

describe('applyCorrelationRules', () => {
    const item = (questionId2: string, optionId2?: string, correlation = 0.5) =>
        ({
            kind1: 'option',
            questionId1: 'gender',
            kind2: optionId2 ? 'option' : 'question',
            questionId2,
            optionId2,
            correlation
        } as CorrelationItem)

    test('a trend suppresses weaker correlations with that question own answers', () => {
        const items = [
            item('political_spectrum', undefined, 0.31),
            item('political_spectrum', 'far_left', 0.24),
            item('political_spectrum', 'left', 0.2),
            item('yearly_salary', 'range_0_20', 0.18)
        ]
        expect(applyCorrelationRules(items).map(i => i.optionId2)).toEqual([
            undefined,
            // the salary answer survives: no trend for that question was shown
            'range_0_20'
        ])
    })

    test('a stronger answer is kept when the trend comes after it', () => {
        // only weaker restatements are dropped, so order matters
        const items = [
            item('political_spectrum', 'far_left', 0.31),
            item('political_spectrum', undefined, 0.24)
        ]
        expect(applyCorrelationRules(items)).toHaveLength(2)
    })

    test('an answer-count correlation neither suppresses nor is suppressed', () => {
        const cardinality = (questionId2: string, correlation: number) =>
            ({
                kind1: 'option',
                questionId1: 'gender',
                kind2: 'cardinality',
                questionId2,
                correlation
            } as CorrelationItem)
        const items = [
            // an answer count must not be mistaken for a whole-question trend
            // and swallow that question's own answers
            cardinality('workplace_issues', 0.3),
            item('workplace_issues', 'burnout', 0.25),
            // nor may a trend suppress the answer count, which says something else
            item('political_spectrum', undefined, 0.2),
            cardinality('political_spectrum', 0.18)
        ]
        expect(applyCorrelationRules(items)).toHaveLength(4)
    })

    test('answers of different questions are unaffected', () => {
        const items = [
            item('political_spectrum', undefined, 0.31),
            item('ai_sentiment', 'excited', 0.2),
            item('hobbies', 'golf', 0.18)
        ]
        expect(applyCorrelationRules(items)).toHaveLength(3)
    })
})

describe('splitQuestionCorrelations', () => {
    const item = (fields: Partial<CorrelationItem>): CorrelationItem =>
        ({
            questionId1: 'gender',
            questionId2: 'other',
            n: 1000,
            sameSection: false,
            correlation: 0.5,
            strength: 'strong',
            direction: 'positive',
            // kinds follow the ids unless a test states them explicitly
            kind1: fields.optionId1 ? 'option' : 'question',
            kind2: fields.optionId2 ? 'option' : 'question',
            ...fields
        } as CorrelationItem)

    test('groups items by the queried question own answers, in option order', () => {
        const question = makeQuestion({
            id: 'gender',
            options: [{ id: 'male' }, { id: 'female' }, { id: 'non_binary' }]
        })
        // deliberately not in option order, to check groups get reordered
        const items = [
            item({ optionId1: 'female', correlation: 0.9 }),
            item({ optionId1: 'male', correlation: 0.8 }),
            item({ optionId1: 'female', correlation: 0.7 })
        ]
        const { questionCorrelations, optionCorrelations } = splitQuestionCorrelations(
            items,
            question
        )
        expect(questionCorrelations).toEqual([])
        expect(optionCorrelations.map(g => g.id)).toEqual(['male', 'female'])
        // within a group, incoming (strongest-first) order is preserved
        expect(optionCorrelations[1].correlations.map(i => i.correlation)).toEqual([0.9, 0.7])
        // options with no correlations produce no group at all
        expect(optionCorrelations.some(g => g.id === 'non_binary')).toBe(false)
    })

    test('items without an own answer describe the question as a whole', () => {
        const question = makeQuestion({ id: 'yearly_salary', options: [{ id: 'range_1' }] })
        const items = [
            // other side is a whole question
            item({ questionId1: 'yearly_salary', questionId2: 'company_size' }),
            // other side is another question's answer: still question-level here
            item({
                questionId1: 'yearly_salary',
                questionId2: 'workplace_perks',
                optionId2: 'compensation'
            })
        ]
        const { questionCorrelations, optionCorrelations } = splitQuestionCorrelations(
            items,
            question
        )
        expect(questionCorrelations).toHaveLength(2)
        expect(optionCorrelations).toEqual([])
    })

    test('keeps answer-count correlations with other questions', () => {
        const question = makeQuestion({ id: 'number_of_employers' })
        const items = [
            item({ questionId2: 'workplace_issues', kind2: 'cardinality' }),
            item({ questionId2: 'yearly_salary' })
        ]
        const { questionCorrelations } = splitQuestionCorrelations(items, question)
        expect(questionCorrelations.map(i => i.kind2)).toEqual(['cardinality', 'question'])
    })

    test("a multiple-choice question's answer count is its whole-question variable", () => {
        const question = makeQuestion({
            id: 'career_issues',
            allowMultiple: true,
            options: [{ id: 'burnout' }]
        })
        const own = { questionId1: 'career_issues', kind1: 'cardinality' as const }
        const items = [
            item({ ...own, questionId2: 'negative_impacts', kind2: 'cardinality' }),
            item({ ...own, questionId2: 'job_happiness', kind2: 'question' }),
            item({ ...own, questionId2: 'hobbies', kind2: 'option', optionId2: 'sports' }),
            // one of the question's own answers still goes to its option group
            item({ questionId1: 'career_issues', optionId1: 'burnout', questionId2: 'age' })
        ]
        const { questionCorrelations, optionCorrelations } = splitQuestionCorrelations(
            items,
            question
        )
        // all three shapes with an answer count on side 1
        expect(questionCorrelations.map(i => i.kind2)).toEqual([
            'cardinality',
            'question',
            'option'
        ])
        expect(optionCorrelations.map(g => g.id)).toEqual(['burnout'])
    })

    test('drops weak correlations, and options left with none', () => {
        const question = makeQuestion({
            id: 'gender',
            options: [{ id: 'male' }, { id: 'female' }]
        })
        const items = [
            item({ optionId1: 'male', strength: 'strong' }),
            item({ optionId1: 'male', strength: 'weak' }),
            item({ optionId1: 'female', strength: 'weak' })
        ]
        const { optionCorrelations } = splitQuestionCorrelations(items, question)
        // female had only a weak correlation, so it gets no group at all
        expect(optionCorrelations.map(g => g.id)).toEqual(['male'])
        expect(optionCorrelations[0].correlations).toHaveLength(1)
    })

    test('caps each option group independently', () => {
        const question = makeQuestion({
            id: 'gender',
            options: [{ id: 'male' }, { id: 'female' }]
        })
        const perOption = OPTION_CORRELATIONS_LIMIT + 3
        const items = [
            ...Array.from({ length: perOption }, () => item({ optionId1: 'male' })),
            ...Array.from({ length: perOption }, () => item({ optionId1: 'female' }))
        ]
        const { optionCorrelations } = splitQuestionCorrelations(items, question)
        // both groups get their own budget rather than competing for a shared one
        expect(optionCorrelations.map(g => g.correlations.length)).toEqual([
            OPTION_CORRELATIONS_LIMIT,
            OPTION_CORRELATIONS_LIMIT
        ])
    })
})

describe('splitEditionCorrelations', () => {
    const makeItem = (fields: Partial<CorrelationItem>): CorrelationItem =>
        ({
            questionId1: 'a',
            questionId2: 'b',
            n: 1000,
            sameSection: false,
            correlation: 0.5,
            // kinds follow the ids unless a test states them explicitly
            kind1: fields.optionId1 ? 'option' : 'question',
            kind2: fields.optionId2 ? 'option' : 'question',
            ...fields
        } as CorrelationItem)

    test('splits into question and answer correlations, preserving order', () => {
        const items = [
            makeItem({ correlation: 0.9, optionId1: 'x' }),
            makeItem({ correlation: 0.8 }),
            makeItem({ correlation: -0.7, optionId2: 'y' }),
            makeItem({ correlation: 0.6 })
        ]
        const { questionCorrelations, answerCorrelations } = splitEditionCorrelations(items)
        expect(questionCorrelations.map(i => i.correlation)).toEqual([0.8, 0.6])
        expect(answerCorrelations.map(i => i.correlation)).toEqual([0.9, -0.7])
    })

    test('applies the limit to each list separately', () => {
        const items = [
            makeItem({ optionId1: 'x' }),
            makeItem({ optionId1: 'y' }),
            makeItem({}),
            makeItem({})
        ]
        const { questionCorrelations, answerCorrelations } = splitEditionCorrelations(items, 1)
        expect(questionCorrelations).toHaveLength(1)
        expect(answerCorrelations).toHaveLength(1)
    })
})

describe('putQuestionFirst', () => {
    const item = {
        kind1: 'question',
        questionId1: 'yearly_salary',
        sectionId1: 'workplace',
        kind2: 'option',
        questionId2: 'gender',
        sectionId2: 'user_info',
        optionId2: 'female',
        n: 4000,
        correlation: -0.04,
        strength: 'weak',
        direction: 'negative',
        sameSection: false
    } as CorrelationItem

    test('swaps sides when the question is second', () => {
        const swapped = putQuestionFirst(item, 'gender')
        expect(swapped.questionId1).toBe('gender')
        expect(swapped.optionId1).toBe('female')
        expect(swapped.sectionId1).toBe('user_info')
        expect(swapped.questionId2).toBe('yearly_salary')
        expect(swapped.optionId2).toBeUndefined()
        // rank correlation is symmetric: value untouched
        expect(swapped.correlation).toBe(-0.04)
    })

    test('leaves items alone when the question is already first', () => {
        expect(putQuestionFirst(item, 'yearly_salary')).toBe(item)
    })

    test('swaps the kinds along with their sides', () => {
        const swapped = putQuestionFirst(item, 'gender')
        expect(swapped.kind1).toBe('option')
        expect(swapped.kind2).toBe('question')

        const cardinalityItem = {
            ...item,
            kind2: 'cardinality',
            optionId2: undefined
        } as CorrelationItem
        const swappedCardinality = putQuestionFirst(cardinalityItem, 'gender')
        expect(swappedCardinality.kind1).toBe('cardinality')
        expect(swappedCardinality.kind2).toBe('question')
    })
})

describe('getCorrelationStrength', () => {
    // derived from the bands rather than hardcoded, so retuning a threshold
    // does not break these
    const nextWeaker = (strength: CorrelationStrength) =>
        CORRELATION_STRENGTHS[CORRELATION_STRENGTHS.indexOf(strength) - 1]

    test('each band boundary maps to its own label, in both directions', () => {
        for (const [strength, lowerBound] of CORRELATION_STRENGTH_BANDS) {
            expect(getCorrelationStrength(lowerBound)).toBe(strength)
            expect(getCorrelationStrength(-lowerBound)).toBe(strength)
            // just below the boundary falls to the next weaker band
            expect(getCorrelationStrength(lowerBound - 0.01)).toBe(nextWeaker(strength))
        }
    })

    test('a larger correlation is never labelled weaker than a smaller one', () => {
        // one scale for every kind of correlation: the old two-table scheme
        // could label 0.27 "moderate" while labelling 0.25 "strong"
        const values = [0.02, 0.09, 0.14, 0.2, 0.26, 0.33, 0.45, 0.8]
        const ranks = values.map(v => CORRELATION_STRENGTHS.indexOf(getCorrelationStrength(v)))
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    })
})

describe('isBlockedPair', () => {
    const q = (id: string, doNotCorrelateWith?: string[]) =>
        ({ id, doNotCorrelateWith } as QuestionApiObject)

    test('blocks the pair in both directions from a single declaration', () => {
        const race = q('race_ethnicity', ['country', 'country_of_origin'])
        const country = q('country')
        expect(isBlockedPair(race, country)).toBe(true)
        // symmetric: the field is only declared on race_ethnicity
        expect(isBlockedPair(country, race)).toBe(true)
    })

    test('leaves other pairs alone', () => {
        const race = q('race_ethnicity', ['country'])
        expect(isBlockedPair(race, q('yearly_salary'))).toBe(false)
        expect(isBlockedPair(q('gender'), q('yearly_salary'))).toBe(false)
    })
})

describe('isNormalizationArtifact', () => {
    test('no_match never becomes a variable', () => {
        expect(isNormalizationArtifact('no_match')).toBe(true)
        expect(isNormalizationArtifact('na')).toBe(false)
        expect(isNormalizationArtifact('padel')).toBe(false)
    })

    test('an unmatched free-form answer is dropped from a multi-value question', () => {
        const question = makeQuestion({ allowMultiple: true })
        const docs = makeDocs([['padel', 'no_match'], ['no_match'], ['padel'], ['running']])
        const encoded = encodeMultiValueQuestion(question, docs, 1)
        expect(encoded.map(e => e.optionId)).not.toContain('no_match')
        expect(encoded.map(e => e.optionId)).toEqual(['padel', 'running'])
        // the respondent whose only answer was unmatched still counts as having
        // answered, so they are a 0 rather than being dropped from the question
        const padel = encoded.find(e => e.optionId === 'padel')!
        expect(Array.from(padel.codes)).toEqual([1, 0, 1, 0])
    })
})

describe('isNonAnswerPair', () => {
    test('only drops a pair when both sides are non-answers', () => {
        expect(isNonAnswerPair('na', 'na')).toBe(true)
        // a single non-answer against a real answer can still be informative
        expect(isNonAnswerPair('na', 'female')).toBe(false)
        expect(isNonAnswerPair('female', 'na')).toBe(false)
        // whole-question sides have no option id at all
        expect(isNonAnswerPair('na', undefined)).toBe(false)
        expect(isNonAnswerPair(undefined, undefined)).toBe(false)
    })
})

describe('isSameItemPair', () => {
    const option = (questionId: string, optionId: string): EncodedQuestion => ({
        question: makeQuestion({ id: questionId, allowMultiple: true }),
        kind: 'option',
        optionId,
        isOrdinal: true,
        values: ['0', '1'],
        cardinality: 2,
        codes: new Int16Array(0)
    })
    const pair = (id1: string, id2: string = id1) =>
        isSameItemPair(option('question1', id1), option('question2', id2))

    test('drops the same item answered in two questions', () => {
        expect(pair('midudev')).toBe(true)
        expect(pair('USA')).toBe(true)
    })

    test('keeps different items', () => {
        expect(pair('midudev', 'fireship')).toBe(false)
    })

    test('keeps numeric ids and range ids: they are positions on a scale', () => {
        expect(pair('4')).toBe(false)
        expect(pair('0')).toBe(false)
        expect(pair('2.5')).toBe(false)
        expect(pair('range_1')).toBe(false)
        expect(pair('range_50_100')).toBe(false)
    })

    test('keeps the ids listed as meaning different things in different questions', () => {
        for (const id of SAME_ID_EXEMPT_OPTION_IDS) {
            expect(pair(id)).toBe(false)
        }
        expect(SAME_ID_EXEMPT_OPTION_IDS).toContain('mobile')
    })

    test('only compares answers: whole questions and answer counts have none', () => {
        const wholeQuestion = {
            ...option('age', 'x'),
            kind: 'question' as const,
            optionId: undefined
        }
        const count = {
            ...option('creators', 'x'),
            kind: 'cardinality' as const,
            optionId: undefined
        }
        expect(isSameItemPair(wholeQuestion, wholeQuestion)).toBe(false)
        expect(isSameItemPair(count, count)).toBe(false)
    })
})

describe('getCorrelationDirection', () => {
    test('sign maps to direction', () => {
        expect(getCorrelationDirection(0.3)).toBe('positive')
        expect(getCorrelationDirection(-0.3)).toBe('negative')
    })
})

describe('getCorrelationQuestions', () => {
    test('applies the meta-question exclusion list', () => {
        const edition = { id: 'devs2026' } as EditionApiObject
        const questionObjects = [
            makeQuestion({ id: 'yearly_salary', editions: ['devs2026'] }),
            makeQuestion({ id: 'skipped', editions: ['devs2026'] }),
            makeQuestion({ id: 'how_can_we_improve', editions: ['devs2026'] })
        ]
        const questions = getCorrelationQuestions({ questionObjects, edition })
        expect(questions.map(q => q.id)).toEqual(['yearly_salary'])
    })
})
