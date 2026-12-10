import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

interface MarkdownContentProps {
  content: string | undefined | null
  className?: string
}

// Headings, paragraphs, quotes and links are styled by the parent
// `.prose-editorial`; only what Tailwind's preflight strips is restored here.
const styles = {
  ul: 'list-disc space-y-2 pl-6',
  ol: 'list-decimal space-y-2 pl-6',
  code: 'text-sm font-mono', /* deslop-keep: real code */
  pre: 'overflow-x-auto',
  table: 'w-full border-collapse',
  th: 'border border-[var(--line)] p-2 text-left',
  td: 'border border-[var(--line)] p-2',
  img: 'aspect-square w-full object-cover',
  hr: 'border-0 border-t border-dashed border-[var(--line)]',
}

export function MarkdownContent({
  content,
  className = '',
}: MarkdownContentProps) {
  if (!content) return null

  return (
    <div className={`prose-flow ${className}`}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {children}
            </a>
          ),
          ul: ({ children }) => <ul className={styles.ul}>{children}</ul>,
          ol: ({ children }) => <ol className={styles.ol}>{children}</ol>,
          code: ({ className, children }) => {
            const isCodeBlock = className?.includes('language-')
            if (isCodeBlock) {
              return (
                <pre className={styles.pre}>
                  <code className="text-sm font-mono">{children}</code>
                </pre>
              )
            }
            return <code className={styles.code}>{children}</code>
          },
          pre: ({ children }) => <>{children}</>,
          table: ({ children }) => (
            <table className={styles.table}>{children}</table>
          ),
          th: ({ children }) => <th className={styles.th}>{children}</th>,
          td: ({ children }) => <td className={styles.td}>{children}</td>,
          img: ({ src, alt }) => (
            <img src={src} alt={alt || ''} className={styles.img} />
          ),
          hr: () => <hr className={styles.hr} />,
        }}
      >
        {content}
      </Markdown>
    </div>
  )
}
