import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { ArrowRight, ArrowUpRight, Menu, Moon, Sun, Wind } from "lucide-react";
import { airData, bands, basics, categories, census, guides } from "./archive";
import CountyEvaluation from "./CountyEvaluation";
import { Category } from "./Category";
import pages from "./pages.json";

const external = {
  airnow: "https://www.airnow.gov/",
  airData,
  census,
  basics,
  guides,
};
type Page = keyof typeof pages;
type Destination = Page | "forecast";
const primary: Page[] = ["aqi-guide", "methodology"];
const route = (key: Destination) => (key === "forecast" ? "/" : "/" + key);
export function usePage() {
  const previousRoute = useRef<string>(null);
  const { pathname, search, hash, key } = useLocation();
  const path = pathname.replace(/^\/|\/$/g, "");
  const page = Object.hasOwn(pages, path) ? (path as Page) : null;
  useLayoutEffect(() => {
    const view = new URLSearchParams(search).get("view");
    document.title =
      (page
        ? pages[page].title
        : view === "future"
          ? "County forecast"
          : view === "historical"
            ? "Historical archive"
            : "Hourly forecast") + " · AirAhead";
    const route = pathname + search;
    const previous = previousRoute.current;
    previousRoute.current = route;
    // A section link wins over the top of the page, on first load too.
    const section = hash && document.getElementById(hash.slice(1));
    if (section) {
      section.focus({ preventScroll: true });
      section.scrollIntoView();
      return;
    }
    if (previous === null) return;

    const main = document.getElementById("main");
    main?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    if (
      !main ||
      previous === route ||
      main.matches(":focus-visible") ||
      !matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) return;

    const fade = main.animate([{ opacity: 0.72 }, { opacity: 1 }], {
      duration: 200,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    });
    return () => fade.cancel();
  }, [hash, key, page, pathname, search]);
  return page;
}
function Brand() {
  return (
    <Link to="/" className="brand" aria-label="AirAhead home">
      <Wind />
      AirAhead
    </Link>
  );
}
export function ExternalLink({
  size = 15,
  to,
  children,
}: {
  size?: number;
  to: keyof typeof external;
  children: ReactNode;
}) {
  return (
    <a href={external[to]} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={size} />
      <span className="sr-only"> (opens in new tab)</span>
    </a>
  );
}
function MainLinks() {
  return (
    <>
      {primary.map((key) => (
        <NavLink key={key} to={route(key)} end>
          {pages[key].title}
        </NavLink>
      ))}
    </>
  );
}
type View = "forecast" | "future" | "historical";
const views = [
  { key: "forecast", label: "Hourly forecast", path: "/" },
  { key: "future", label: "County forecast", path: "/?view=future" },
  { key: "historical", label: "Historical", path: "/?view=historical" },
] as const;

function ViewLinks({ mode }: { mode: View | null }) {
  return views.map(({ key, label, path }) => (
    <Link key={key} to={path} aria-current={key === mode ? "page" : undefined}>
      {label}
    </Link>
  ));
}

export function Header({
  mode,
  dark,
  menuOpen,
  onToggle,
  onOpenMenu,
}: {
  mode: View | null;
  dark: boolean;
  menuOpen: boolean;
  onToggle: () => void;
  onOpenMenu: () => void;
}) {
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header>
        <div className="wrap">
          <Brand />
          <nav className="mode" aria-label="Forecast views">
            <ViewLinks mode={mode} />
          </nav>
          <nav aria-label="Primary" className="primary">
            <MainLinks />
          </nav>
          <button
            className="menu"
            aria-label="Menu"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            aria-controls="mobileNavigation"
            onClick={onOpenMenu}
          >
            <Menu />
          </button>
          <button
            className="theme-toggle"
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            onClick={onToggle}
          >
            {dark ? <Sun size={20} /> : <Moon size={20} />}
          </button>
        </div>
      </header>
    </>
  );
}
export function MenuLinks({
  mode,
  onClose,
}: {
  mode: View | null;
  onClose: () => void;
}) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="menuLinks"
      onClick={(e) => {
        if (
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey &&
          (e.target as Element).closest("a")
        ) {
          onClose();
        }
      }}
    >
      <div>
        <ViewLinks mode={mode} />
      </div>
      <div>
        <MainLinks />
      </div>
    </nav>
  );
}
const footerGroups = [
  [
    "Resources",
    [
      ["Data sources", "/methodology#data-sources"],
      ["FAQ", "/faq"],
    ],
  ],
  [
    "Information",
    [
      ["About", "/about"],
      ["Privacy", "/privacy"],
    ],
  ],
] as const;

export function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer>
      <div className="wrap legal">
        <div className="footer-about">
          <Brand />
          <p className="tagline">Know your air before you step out.</p>
          <p>
            Explore hourly air quality forecasts, county estimates,
            and historical AQI across the United States.
          </p>
        </div>
        <nav aria-label="More information">
          {footerGroups.map(([group, links]) => (
            <div key={group}>
              <h2 id={"footer-" + group}>{group}</h2>
              <ul aria-labelledby={"footer-" + group}>
                {links.map(([label, to]) => (
                  <li key={to}>
                    <Link to={to}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <small>© {year} AirAhead. All rights reserved.</small>
      </div>
    </footer>
  );
}
type Section = {
  heading: string;
  id?: string;
  text?: string;
  sections?: Section[];
  link?: string;
  to?: string;
  scale?: boolean;
  countyEvaluation?: boolean;
};
function SectionLink({ to, link }: Section) {
  if (!to || !link) return null;
  if (Object.hasOwn(external, to))
    return <ExternalLink to={to as keyof typeof external}>{link}</ExternalLink>;
  return (
    <Link to={route(to as Destination)}>
      {link}
      <ArrowRight size={18} />
    </Link>
  );
}
function CategoryTable() {
  return (
    <table className="categoryTable" aria-label="AQI categories">
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">AQI</th>
          <th scope="col">General guidance</th>
        </tr>
      </thead>
      <tbody>
        {categories.map(([name, guidance], i) => (
          <tr key={name}>
            <th scope="row">
              <Category index={i} />
            </th>
            <td>
              {i === 5 ? "301+" : bands[i] + (i ? 1 : 0) + "–" + bands[i + 1]}
            </td>
            <td>{guidance}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const anchor = ({ id, heading }: Section) =>
  id ??
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function Contents({ sections }: { sections: Section[] }) {
  const grouped = sections.some((section) => section.sections);
  const link = (section: Section) => (
    <Link to={"#" + anchor(section)}>{section.heading}</Link>
  );
  return (
    <nav
      className={grouped ? "toc grouped" : "toc"}
      aria-labelledby="toc-title"
    >
      <p id="toc-title">On this page</p>
      <ul>
        {sections.map((section) => (
          <li key={section.heading}>
            {link(section)}
            {section.sections && (
              <ul>
                {section.sections.map((child) => (
                  <li key={child.heading}>{link(child)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
function ArticleSection({
  section,
  level,
}: {
  section: Section;
  level: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section id={anchor(section)} tabIndex={-1}>
      <Heading>{section.heading}</Heading>
      {section.text && <p>{section.text}</p>}
      {section.scale && <CategoryTable />}
      {section.countyEvaluation && <CountyEvaluation />}
      <SectionLink {...section} />
      {section.sections?.map((child) => (
        <ArticleSection key={child.heading} section={child} level={3} />
      ))}
    </section>
  );
}
export function ReadingPage({ id }: { id: Page }) {
  const page = pages[id];
  const sections: Section[] = page.sections;
  return (
    <>
      <div className="pageBanner">
        <h1>{page.title}</h1>
        <p>{page.intro}</p>
      </div>
      <div className="readingLayout">
        <Contents sections={sections} />
        <article>
          {sections.map((section) => (
            <ArticleSection key={section.heading} section={section} level={2} />
          ))}
        </article>
      </div>
    </>
  );
}
