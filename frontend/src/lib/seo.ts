/**
 * Social previews (Open Graph + Twitter cards) and canonical/hreflang links.
 *
 * The root route sets the site-wide defaults and the URL tags; each page route
 * returns `pageMeta(...)` from its `head()`. TanStack Router dedupes meta tags
 * by `name`/`property`, the deepest route winning, so pages only override what
 * they know (title, description, image).
 *
 * Crawlers need absolute URLs: the site origin comes from `VITE_SITE_URL`
 * (build arg, like the other `VITE_*`), images go through `getStrapiMedia`.
 */
import { getLocale, localizeUrl } from '#/paraglide/runtime'
import type { Locale } from '#/paraglide/runtime'
import { m } from '#/paraglide/messages'
import { getStrapiMedia } from './strapi-utils'

export const SITE_URL: string = String(
  import.meta.env.VITE_SITE_URL || 'http://localhost:3000',
).replace(/\/+$/, '')

const SITE_NAME = 'Désordre Radio'
/** 1200×630, the wordmark on the brand orange (`public/og-default.png`). */
const DEFAULT_IMAGE = `${SITE_URL}/og-default.png`
const OG_LOCALE: Record<Locale, string> = { fr: 'fr_FR', en: 'en_GB' }

type Meta = Record<string, string>

type PageMeta = {
  /** Page title, without the site name. */
  title?: string
  description?: string | null
  /** Strapi media URL (relative or absolute). */
  image?: string | null
  imageAlt?: string | null
  /** Open Graph type: `article` for articles/replays, else `website`. */
  type?: 'website' | 'article'
}

/** Descriptions are cut to ~200 chars: previews truncate long ones anyway. */
function clip(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}

/** Meta tags for one page. Omitted fields keep the root defaults. */
export function pageMeta({
  title,
  description,
  image,
  imageAlt,
  type,
}: PageMeta): Array<Meta> {
  const meta: Array<Meta> = []
  if (title) {
    const full = `${title} — ${SITE_NAME}`
    meta.push(
      { title: full },
      { property: 'og:title', content: title },
      { name: 'twitter:title', content: title },
    )
  }
  if (description) {
    const text = clip(description)
    meta.push(
      { name: 'description', content: text },
      { property: 'og:description', content: text },
      { name: 'twitter:description', content: text },
    )
  }
  const imageUrl = getStrapiMedia(image)
  if (imageUrl) {
    const alt = imageAlt || title || SITE_NAME
    meta.push(
      { property: 'og:image', content: imageUrl },
      { property: 'og:image:alt', content: alt },
      { name: 'twitter:image', content: imageUrl },
      { name: 'twitter:image:alt', content: alt },
    )
  }
  if (type) meta.push({ property: 'og:type', content: type })
  return meta
}

/** Site-wide defaults, set by the root route. */
export function defaultMeta(): Array<Meta> {
  const locale = getLocale()
  const description = m.meta_description()
  return [
    { title: m.meta_title() },
    { name: 'description', content: description },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:type', content: 'website' },
    { property: 'og:locale', content: OG_LOCALE[locale] },
    ...(Object.keys(OG_LOCALE) as Array<Locale>)
      .filter((l) => l !== locale)
      .map((l) => ({ property: 'og:locale:alternate', content: OG_LOCALE[l] })),
    { property: 'og:title', content: m.meta_title() },
    { property: 'og:description', content: description },
    { property: 'og:image', content: DEFAULT_IMAGE },
    { property: 'og:image:alt', content: SITE_NAME },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: m.meta_title() },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: DEFAULT_IMAGE },
    { name: 'twitter:image:alt', content: SITE_NAME },
  ]
}

/**
 * `og:url`, canonical and hreflang alternates for a route pathname. Router
 * pathnames are de-localized (`/emissions`); the current locale's prefix is
 * added back. Search params (pagination) are left out of the canonical.
 */
export function urlTags(pathname: string): {
  meta: Array<Meta>
  links: Array<Meta>
} {
  // Index routes match as `/emissions/`: canonical URLs have no trailing slash.
  const base = new URL(pathname.replace(/(.)\/+$/, '$1'), SITE_URL)
  const href = (locale?: Locale) =>
    localizeUrl(base, locale ? { locale } : undefined).href
  return {
    meta: [{ property: 'og:url', content: href() }],
    links: [
      { rel: 'canonical', href: href() },
      { rel: 'alternate', hrefLang: 'fr', href: href('fr') },
      { rel: 'alternate', hrefLang: 'en', href: href('en') },
      { rel: 'alternate', hrefLang: 'x-default', href: href('fr') },
    ],
  }
}
