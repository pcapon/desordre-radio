import { createFileRoute, Link } from '@tanstack/react-router'
import { m } from '#/paraglide/messages'
import { pageMeta } from '@/lib/seo'

export const Route = createFileRoute('/about')({
  head: () => ({
    meta: pageMeta({ title: m.nav_about(), description: m.about_lead() }),
  }),
  component: About,
})

function About() {
  return (
    <main className="page-wrap pb-12 pt-10 sm:pt-16">
      <section>
        <h1 className="section-title mb-12">
          Désordre Radio
        </h1>
        <div className="prose-editorial read-measure">
          <p className="text-2xl leading-snug">
            {m.about_lead()}
          </p>
          <h2>{m.about_listen_title()}</h2>
          <p>
            {m.about_listen_text()}
          </p>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/replays" className="demo-button">
            {m.about_browse()}
          </Link>
        </div>
      </section>
    </main>
  )
}
