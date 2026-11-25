import React from 'react'
import Tooltip from 'core/components/Tooltip'
import { Bucket, FacetBucket, QuestionMetadata } from '@devographics/types'
import { HorizontalBarChartState, OtherBucketsType } from './types'
import './OtherBucketMarker.scss'
import { useI18n } from '@devographics/react-i18n'
import { NewIndicator } from 'core/blocks/block/NewQuestionIndicator'
import { usePageContext } from 'core/helpers/pageContext'

const compareWithPreviousEdition = true

export const OtherBucketMarker = ({
    mainBucket,
    otherBucket,
    otherBucketsType,
    getWidth,
    viewDefinition,
    question
}: {
    mainBucket: Bucket | FacetBucket
    otherBucket: Bucket | FacetBucket
    otherBucketsType: OtherBucketsType
    getWidth: (v: number) => number
    viewDefinition: HorizontalBarChartState['viewDefinition']
    question: QuestionMetadata
}) => {
    const { getString } = useI18n()
    const { getValue, formatValue } = viewDefinition
    const { currentEdition } = usePageContext()
    const mainValue = getValue(mainBucket)
    const mainWidth = getWidth(mainValue)
    const otherValue = getValue(otherBucket)
    const delta = otherValue - mainValue
    const absoluteDelta = Math.round(Math.abs(delta))
    const deltaIsNegative = otherValue > mainValue
    // if (deltaIsNegative) {
    //     return null
    // }
    const deltaAbsoluteWidth = getWidth(absoluteDelta)
    // we need to express the delta's width as a percentage of the main width
    const deltaRelativeWidth = (deltaAbsoluteWidth * 100) / mainWidth
    const style = { '--deltaWidthPercentage': deltaRelativeWidth }

    let indexDelta = otherBucket.index - mainBucket.index
    if (isNaN(indexDelta)) {
        // will happen for nested charts where buckets don't have indexes
        indexDelta = 0
    }
    const absoluteIndexDelta = Math.abs(indexDelta)
    const indexDeltaIsNegative = indexDelta < 0

    const tooltipSegments = []

    if (compareWithPreviousEdition) {
        if (absoluteDelta > 0) {
            tooltipSegments.push(
                getString(
                    `charts.other_bucket.${otherBucketsType}.percents.${
                        deltaIsNegative ? 'negative' : 'positive'
                    }`,
                    { values: { value: absoluteDelta } }
                )?.t
            )
        }
        if (absoluteIndexDelta > 0) {
            tooltipSegments.push(
                getString(
                    `charts.other_bucket.ranks.${indexDeltaIsNegative ? 'negative' : 'positive'}`,
                    { values: { value: absoluteIndexDelta } }
                )?.t
            )
        }
    }

    const option = question?.options?.find(o => o.id === mainBucket.id)
    const isNewOption = option?.yearAdded === currentEdition.year

    return (
        <Tooltip
            trigger={
                <div
                    className={`other-bucket-marker other-bucket-marker-${
                        deltaIsNegative ? 'negativeDelta' : 'positiveDelta'
                    }`}
                    style={style}
                >
                    <div className="other-bucket-metadata">
                        {indexDelta !== 0 && (
                            <span className="other-bucket-index-delta" style={style}>
                                <span className="other-bucket-index-delta-sign">
                                    {indexDelta > 0 ? '+' : '-'}
                                </span>
                                <span className="other-bucket-index-delta-value">
                                    {Math.abs(indexDelta)}
                                </span>
                            </span>
                        )}
                        {isNewOption && (
                            <NewIndicator labelId="general.newly_added.predefined_option" />
                        )}
                    </div>
                </div>
            }
            contents={<div>{tooltipSegments.join(', ')}</div>}
            showBorder={false}
        />
    )
}

export default OtherBucketMarker
