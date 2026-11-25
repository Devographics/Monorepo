import { getEntityFragment } from './getEntityFragment'

export const getMetadataQuery = ({
    surveyId,
    editionId
}: {
    surveyId: string
    editionId: string
}) => {
    return `
query {
    dataAPI {
        _metadata {
            surveys {
                id
                name
                homepageUrl
                status
                imageUrl
            }
        }
        surveys {
            ${surveyId} {
                _metadata {
                    domain
                    id
                    name
                    homepageUrl
                    imageUrl
                    emailOctopus {
                        listId
                        submitUrl
                    }
                    partners {
                        name
                        url
                        imageUrl
                    }
                    editions {
                        year
                        id
                        resultsUrl
                        imageUrl
                    }
                }
                ${editionId} {
                    _stats {
                        totalRespondents
                    }
                    _metadata {
                        id
                        year
                        status
                        startedAt
                        endedAt
                        questionsUrl
                        issuesUrl
                        discordUrl
                        resultsUrl
                        imageUrl
                        faviconUrl
                        socialImageUrl
                        hashtag
                        enableChartSponsorships
                        tshirt {
                            images
                            url
                            price
                            designerUrl
                        }
                        sponsors {
                            id
                            name
                            url
                            imageUrl
                        }
                        credits {
                            id
                            role
                            ${getEntityFragment()}
                        }
                        sections {
                            id
                            questions {
                                id
                                sectionIdOverride
                                template
                                i18nNamespace
                                optionsNamespace
                                optionsAreNumeric
                                optionsAreRange
                                optionsAreSequential
                                allowMultiple
                                allowComment
                                allowOther
                                isFreeform
                                yearAdded
                                limit
                                doNotCorrelateWith
                                entity {
                                    id
                                    name
                                    nameClean
                                    nameHtml
                                    alias
                                }
                                options {
                                    ${getEntityFragment()}
                                    group
                                    id
                                    value
                                    average
                                    lowerBound
                                    upperBound
                                    yearAdded
                                }
                                groups {
                                    id
                                    average
                                    lowerBound
                                    upperBound
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}`
}
