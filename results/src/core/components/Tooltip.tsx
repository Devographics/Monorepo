import React, { createContext, useContext, useRef, useState } from 'react'
import styled, { css } from 'styled-components'

import * as RadixTooltip from '@radix-ui/react-tooltip'

export const getTooltipContent = element => styled(element)`
    background: var(--backgroundAltColor);
    font-size: var(--fontSizeSmall);
    padding: calc(var(--spacing) * 0.3) calc(var(--spacing) * 0.6);
    border: 1px solid var(--borderColor);
    z-index: 10000;
    pointer-events: none;
    p:last-child {
        margin: 0;
    }
    // see https://www.joshwcomeau.com/css/designing-shadows/
    /* filter: drop-shadow(1px 2px 8px hsl(220deg 60% 50% / 0.3))
    drop-shadow(2px 4px 16px hsl(220deg 60% 50% / 0.3))
    drop-shadow(4px 8px 32px hsl(220deg 60% 50% / 0.3)); */
`

export const TooltipContent_ = getTooltipContent(RadixTooltip.Content)

const Trigger = styled(RadixTooltip.Trigger)`
    /* background: none;
    border: none;
    padding: 0;
    display: inline-block; */

    ${props => {
        if (props.$clickable) {
            return css`
                cursor: pointer;
            `
        }
    }}
`

const Arrow = styled(RadixTooltip.Arrow)`
    fill: var(--backgroundAltColor);
    stroke: var(--textColor);
    stroke-width: 2px;
`

/*

Nested tooltips: an element inside a tooltip's `trigger` can itself be a <Tooltip>.

Pointer and focus events bubble from the inner trigger up to the outer one, so the
innermost trigger "claims" each event and outer triggers skip their Radix handlers
for claimed events (calling preventDefault() makes Radix skip its own handler).

When the pointer leaves the inner trigger but is still over the outer one, the outer
tooltip is reopened (Radix only opens a tooltip once per pointer entry).

*/
const claimedEvents = new WeakSet<Event>()

const claimEvent = (event: React.SyntheticEvent) => {
    if (claimedEvents.has(event.nativeEvent)) {
        // a nested tooltip already handled this event
        event.preventDefault()
    } else {
        claimedEvents.add(event.nativeEvent)
    }
}

type ParentTooltipContextValue = {
    reopenIfHovered: () => void
}

const ParentTooltipContext = createContext<ParentTooltipContextValue | null>(null)

export const Tooltip = ({
    trigger,
    contents,
    asChild = true,
    clickable = false,
    showBorder = true
}) => {
    const [open, setOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const parentTooltip = useContext(ParentTooltipContext)

    const contextValue = {
        reopenIfHovered: () => {
            if (triggerRef.current?.matches(':hover')) {
                setOpen(true)
            }
        }
    }

    const handlePointerLeave = () => {
        if (parentTooltip) {
            parentTooltip.reopenIfHovered()
        }
    }

    return (
        <RadixTooltip.Provider>
            <RadixTooltip.Root delayDuration={100} open={open} onOpenChange={setOpen}>
                <ParentTooltipContext.Provider value={contextValue}>
                    <Trigger
                        ref={triggerRef}
                        className={`tooltip-trigger ${
                            showBorder ? 'tooltip-trigger-withBorder' : ''
                        }`}
                        asChild={asChild}
                        $clickable={clickable}
                        onPointerMove={claimEvent}
                        onFocus={claimEvent}
                        onPointerLeave={handlePointerLeave}
                    >
                        {trigger}
                    </Trigger>
                </ParentTooltipContext.Provider>
                <RadixTooltip.Portal>
                    <TooltipContent_ side="top" sideOffset={10}>
                        {contents}
                        {/* <Arrow /> */}
                    </TooltipContent_>
                </RadixTooltip.Portal>
            </RadixTooltip.Root>
        </RadixTooltip.Provider>
    )
}

export default Tooltip
