import { useEffect, useRef } from 'react'
import { copyToClipboard } from '@/lib/utils'

const COPY_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'
const CHECK_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'

/** Attach a copy-to-clipboard button to every <pre> code block under `root`. */
function decorateCodeBlocks(root: HTMLElement) {
  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.querySelector(':scope > button[data-copy-code]')) return
    pre.classList.add('relative', 'group/code')

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.dataset.copyCode = 'true'
    btn.title = 'Copy code'
    btn.setAttribute('aria-label', 'Copy code')
    btn.className =
      'absolute right-1.5 top-1.5 rounded-md border bg-background/80 p-1.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus:opacity-100 group-hover/code:opacity-100'
    btn.innerHTML = COPY_ICON

    let resetTimer: ReturnType<typeof setTimeout> | undefined
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code')
      const text = ((code ?? pre) as HTMLElement).innerText.replace(/\n$/, '')
      const ok = await copyToClipboard(text)
      if (!ok) return
      btn.innerHTML = CHECK_ICON
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => { btn.innerHTML = COPY_ICON }, 1500)
    })

    pre.appendChild(btn)
  })
}

interface HtmlContentProps {
  html: string
  className?: string
}

/** Renders trusted rich-text HTML (ticket messages, story comments) with a
 *  copy button on each code block. */
export function HtmlContent({ html, className }: HtmlContentProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (ref.current) decorateCodeBlocks(ref.current)
  }, [html])

  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />
}
