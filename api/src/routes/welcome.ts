import { Request, Response } from 'express'
import { EnvVar, getEnvVar } from '@devographics/helpers'
import { loadOrGetLocales } from '../load/locales/locales'

const githubUrl = 'https://github.com/Devographics/Monorepo/tree/main/api'

const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/*

Get a translator for the given locale. When the same key is defined in
several contexts (e.g. general.title in both surveys and tokyodev), the
last one wins so that config-specific contexts can override shared ones.

*/
const getTranslator = async (localeId: string) => {
    let strings: Array<{ key: string; t: string }> = []
    try {
        const locales = await loadOrGetLocales()
        const locale = locales.find(l => l.id === localeId) || locales.find(l => l.id === 'en-US')
        if (locale) {
            strings = locale.strings
        }
    } catch (error) {
        console.error('welcome: could not load locales, using default strings')
    }
    return (key: string) => {
        let value = key
        for (const s of strings) {
            if (s.key === key && s.t) {
                value = s.t
            }
        }
        return escapeHtml(value.trim())
    }
}

const getItem = ({
    url,
    label,
    description
}: {
    url: string
    label: string
    description: string
}) => `
            <div class="item">
                <a href="${escapeHtml(url)}">${label}</a>
                <span>${description}</span>
            </div>`

// Express 4 doesn't catch errors in async handlers, so an uncaught
// error here would crash the whole server
export const welcomeHandler = async (req: Request, res: Response) => {
    try {
        await renderWelcome(req, res)
    } catch (error) {
        console.error('welcome: error rendering page', error)
        res.status(500).send('Error rendering welcome page')
    }
}

const renderWelcome = async (req: Request, res: Response) => {
    const localeId = typeof req.query.locale === 'string' ? req.query.locale : 'en-US'
    const t = await getTranslator(localeId)

    const title = t('api.welcome.title')
    const host = req.get('host') || ''
    // behind a proxy req.protocol is usually http, so only use it for local dev
    const protocol = host.startsWith('localhost') ? req.protocol : 'https'
    const graphqlUrl = `${protocol}://${host}/graphql`

    const items = [
        getItem({
            url: graphqlUrl,
            label: t('api.welcome.graphql_endpoint'),
            description: t('api.welcome.graphql_endpoint.description')
        })
    ]

    const graphiqlUrl = getEnvVar(EnvVar.GRAPHIQL_URL)
    if (graphiqlUrl) {
        items.push(
            getItem({
                url: graphiqlUrl,
                label: t('api.welcome.graphiql'),
                description: t('api.welcome.graphiql.description')
            })
        )
    }

    items.push(
        getItem({
            url: githubUrl,
            label: t('api.welcome.github'),
            description: t('api.welcome.github.description')
        })
    )

    const html = `<!DOCTYPE html>
<html lang="${escapeHtml(localeId)}">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content="${title}" />
        <title>${title}</title>
        <style>
            body {
                background: #222429;
                color: #e1e1e1;
                font-family: 'Courier New', Courier, monospace;
                font-size: 18px;
                margin: 0;
            }
            .main {
                display: flex;
                justify-content: center;
                align-items: center;
                flex-direction: column;
                min-height: 100vh;
            }
            h1 {
                margin: 0 0 30px 0;
            }
            .item {
                text-align: center;
                margin-bottom: 30px;
                display: flex;
                align-items: center;
                flex-direction: column;
            }
            .item a {
                display: block;
                color: #41c7c7;
                padding: 10px;
                border: 1px solid #41c7c7;
                border-radius: 3px;
                width: 100%;
                max-width: 200px;
                text-decoration: none;
                margin-bottom: 10px;
            }
            .item a:hover {
                background: #41c7c7;
                color: #e1e1e1;
            }
            .item span {
                font-size: 14px;
                display: block;
            }
        </style>
    </head>
    <body>
        <main class="main">
            <h1>${title}</h1>${items.join('')}
        </main>
    </body>
</html>`

    res.status(200).type('html').send(html)
}
