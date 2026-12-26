const siteLinks = [
  { label: "Component stories", href: "./storybook/" },
  { label: "Source code", href: "https://github.com/moritzbrantner/timeline-editor" },
  { label: "Documentation", href: "https://github.com/moritzbrantner/timeline-editor#readme" },
  { label: "Workflow Editor", href: "https://moritzbrantner.github.io/workflow-editor/" },
  { label: "Graph Editor", href: "https://moritzbrantner.github.io/graph-editor/" },
];

/** Ways off this page: a row on wide screens, a "Links" menu on phones. */
export function SiteLinks() {
  return (
    <nav aria-label="Links">
      <ul className="dev-links">{siteLinks.map(renderLink)}</ul>
      <details className="dev-links-menu">
        <summary className="dev-button">Links</summary>
        <ul>{siteLinks.map(renderLink)}</ul>
      </details>
    </nav>
  );
}

function renderLink({ label, href }: (typeof siteLinks)[number]) {
  const external = href.startsWith("https:");
  return (
    <li key={href}>
      <a href={href}>
        {label}
        {external ? (
          <>
            <span aria-hidden="true"> ↗</span>
            <span className="dev-sr-only"> (other site)</span>
          </>
        ) : null}
      </a>
    </li>
  );
}
