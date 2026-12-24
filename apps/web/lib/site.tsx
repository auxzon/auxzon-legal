import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "./ui";

/** Set to "true" on the server when real firms may come in. Until then the site says that it is early, and search engines are asked to stay away. */
export const open = () => process.env.SITE_OPEN === "true";
export const contact = () => process.env.CONTACT_EMAIL ?? "";
export const PAGES = [["/how", "How it works"], ["/security", "Security"], ["/plans", "Plans"]] as const;

export async function Site({ children }: { children: ReactNode }) {
  const known = (await cookies()).getAll().some((c) => c.name.endsWith("auxzon_session")), mail = contact();
  return <div className="site">
    <a className="skip" href="#main">Skip to the content</a>
    <header><div className="in"><Link className="brand" href={known ? "/welcome" : "/"}><Mark size={30} />Auxzon Legal</Link>
      <nav aria-label="Website">{PAGES.map(([to, name]) => <Link key={to} href={to}>{name}</Link>)}</nav>
      <div className="acts">{known ? <a className="button primary" href="/">Open the app</a> : <><Link className="button" href="/login">Sign in</Link><Link className="button primary" href="/signup">Start a free trial</Link></>}</div></div></header>
    {!open() && <aside className="early" aria-label="Notice"><p><b>Early version.</b> Try it with the sample case or invented papers. Please do not add real client papers yet.</p></aside>}
    <main id="main" tabIndex={-1}>{children}</main>
    <footer><div className="in"><p><b>Auxzon Legal</b><br />Software for advocates. Not a law firm, and not legal advice.</p>
      <nav aria-label="More">{PAGES.map(([to, name]) => <Link key={to} href={to}>{name}</Link>)}<Link href="/login">Sign in</Link>{mail && <a href={`mailto:${mail}`}>{mail}</a>}</nav></div></footer>
  </div>;
}

export const Start = ({ title, children }: { title: string; children: ReactNode }) => <section className="closing"><div className="in"><div><h2>{title}</h2><p>{children}</p></div><Link className="button" href="/signup">Start a free trial</Link></div></section>;

/** A picture of the real app with the invented sample case. Phones get their own, so that it can be read. */
export const Shot = ({ name, alt, w, h, phone, first }: { name: string; alt: string; w: number; h: number; phone: number; first?: boolean }) => <picture className="shot-of">
  <source media="(max-width: 640px)" srcSet={`/site/${name}-phone.webp`} width={390} height={phone} />
  <img src={`/site/${name}.webp`} alt={alt} width={w} height={h} loading={first ? "eager" : "lazy"} decoding="async" />
</picture>;
