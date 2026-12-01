const PORTFOLIO_HOST = "portfolio.helloworld0822.xyz";
const BLOG_HOST = "blog.helloworld0822.xyz";

export const PORTFOLIO_URL = `https://${PORTFOLIO_HOST}`;
export const BLOG_URL = `https://${BLOG_HOST}`;

export function isBlogHost(): boolean {
  return window.location.hostname === BLOG_HOST;
}

export function isPortfolioHost(): boolean {
  return (
    window.location.hostname === PORTFOLIO_HOST ||
    window.location.hostname === "helloworld0822.xyz"
  );
}

const CANONICAL_HOSTS = new Map([
  ["blog.helloworld0822.site", BLOG_HOST],
  ["portfolio.helloworld0822.site", PORTFOLIO_HOST],
  ["helloworld0822.site", PORTFOLIO_HOST],
  ["helloworld0822.xyz", PORTFOLIO_HOST],
]);

export function canonicalSiteUrl(): string | null {
  const targetHost = CANONICAL_HOSTS.get(window.location.hostname);
  if (!targetHost) return null;

  return `https://${targetHost}${window.location.pathname}${window.location.search}${window.location.hash}`;
}
