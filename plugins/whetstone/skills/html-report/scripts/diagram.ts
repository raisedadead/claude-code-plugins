import type { Diagram } from './layout.ts'

type Drawn = Awaited<ReturnType<Diagram>>

type Viewport = { width: number; height: number }

type Shot = { screenshot(options: { path: string }): Promise<void> }

type Page = {
  setContent(html: string): Promise<void>
  addScriptTag(options: { path: string }): Promise<void>
  evaluate<Argument, Result>(run: (argument: Argument) => Promise<Result>, argument: Argument): Promise<Result>
  goto(url: string, options: { waitUntil: 'load' }): Promise<void>
  $$(selector: string): Promise<Shot[]>
  close(): Promise<void>
}

type PageOptions = { viewport: Viewport; offline: true; colorScheme?: 'light'; javaScriptEnabled?: false }

export type Browser = { newPage(options: PageOptions): Promise<Page>; close(): Promise<void> }

export type Chromium = { launch(options: { chromiumSandbox: boolean }): Promise<Browser> }

type Config = { startOnLoad: boolean; fontFamily: string; themeVariables: { fontFamily: string } }

type Request = { definition: string; id: string; font: string }

declare const mermaid: { initialize(config: Config): void; render(id: string, definition: string): Promise<{ svg: string }> }

const FONT = 'Helvetica, Arial, sans-serif'

async function renderInPage({ definition, id, font }: Request): Promise<Drawn | { error: string }> {
  mermaid.initialize({ startOnLoad: false, fontFamily: font, themeVariables: { fontFamily: font } })

  try {
    document.body.innerHTML = (await mermaid.render(id, definition)).svg
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  const svg = document.body.querySelector('svg')

  if (!svg) return { error: 'mermaid drew no SVG' }

  svg.style.backgroundColor = 'white'

  const title = svg.firstChild instanceof SVGTitleElement ? (svg.firstChild.textContent ?? '') : ''
  const desc = [...svg.children].findLast((child) => child instanceof SVGDescElement)?.textContent ?? ''

  return { svg: new XMLSerializer().serializeToString(svg), title, desc }
}

export async function drawDiagram(browser: Browser, script: string, definition: string, n: number): Promise<Drawn> {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, offline: true })

  try {
    await page.setContent('<!doctype html><html><body></body></html>')
    await page.addScriptTag({ path: script })

    const drawn = await page.evaluate(renderInPage, { definition, id: `figure-${n}`, font: FONT })

    if ('error' in drawn) throw new Error(drawn.error)

    return drawn
  } finally {
    await page.close()
  }
}
