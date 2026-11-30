import { BLOG_URL, PORTFOLIO_URL, isBlogHost, isPortfolioHost } from "../lib/site";

const linkClassName = "text-ink-muted transition-colors hover:text-primary";

const Footer = () => {
  const portfolioHref = isBlogHost() ? PORTFOLIO_URL : "/";
  const blogHref = isPortfolioHost() ? `${BLOG_URL}/blog` : "/blog";
  return (
    <footer className="border-t border-border bg-surface py-8">
      <div className="stitch-layout flex flex-col items-center justify-between gap-4 text-sm sm:flex-row">
        <p className="text-ink-muted">&copy; {new Date().getFullYear()} Helloworld0822</p>
        <nav aria-label="바닥글 링크" className="flex flex-wrap justify-center gap-x-5 gap-y-2">
          <a href={portfolioHref} className={linkClassName}>포트폴리오</a>
          <a href={blogHref} className={linkClassName}>블로그</a>
          <a href="https://github.com/Helloworld0822" className={linkClassName}>GitHub</a>
          <a href="mailto:a100822@naver.com" className={linkClassName}>이메일</a>
        </nav>
        <a href="#top" className="text-primary-hover hover:underline">맨 위로 ↑</a>
      </div>
    </footer>
  );
};

export default Footer;
