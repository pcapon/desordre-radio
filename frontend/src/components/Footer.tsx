import { Link } from '@tanstack/react-router'
import styles from './Footer.module.css'
import { m } from '#/paraglide/messages'

export default function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className={styles.footer}>
      <div className={`page-wrap ${styles.inner}`}>
        <nav className={styles.nav} aria-label={m.footer_nav_label()}>
          <Link to="/">{m.footer_live()}</Link>
          <Link to="/emissions">{m.footer_shows()}</Link>
          <Link to="/replays">{m.footer_replay()}</Link>
          <Link to="/blog">{m.footer_blog()}</Link>
          <Link to="/about">{m.nav_about()}</Link>
        </nav>
        <p className={styles.base}>
          <span>
            &copy; {year} Désordre Radio, {m.footer_tagline().toLowerCase()}
          </span>
          <span>
            {m.footer_credit()}{' '}
            <a
              href="https://portfolio.pierre-capon.fr/"
              target="_blank"
              rel="noopener"
            >
              Pierre Capon
            </a>
          </span>
        </p>
      </div>
    </footer>
  )
}
