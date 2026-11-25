import React from 'react'
import { T } from '@devographics/react-i18n'
import Tooltip from 'core/components/Tooltip'
import { QuestionMetadata } from '@devographics/types'
import { usePageContext } from 'core/helpers/pageContext'
import { NewIcon } from '@devographics/icons'
import Holographic from 'core/components/Holographic'

const defaultLabelId = 'general.newly_added'

export const NewQuestionIndicator = ({ question }: { question?: QuestionMetadata }) => {
    const pageContext = usePageContext()
    const { currentEdition } = pageContext
    const isNew = question?.yearAdded === currentEdition.year
    return isNew ? <NewIndicator /> : null
}

export const NewIndicator = ({ labelId }: { labelId?: string }) => {
    return (
        <Tooltip
            trigger={
                <span className="question-label-new">
                    <Holographic applyTo="stroke">
                        <NewIcon size="none" />
                    </Holographic>
                </span>
            }
            contents={<T token={labelId || defaultLabelId} />}
            showBorder={false}
        />
    )
}
