export interface IQuote {
  __component: 'shared.quote'
  id: number
  body: string
  title?: string
}

export function Quote({ body, title }: Readonly<IQuote>) {
  // Styled by the parent `.prose-editorial blockquote`.
  return (
    <blockquote>
      <p>{body}</p>
      {title && (
        <cite className="mt-3 block text-base not-italic text-[var(--fg-soft)]">
          {title}
        </cite>
      )}
    </blockquote>
  )
}
