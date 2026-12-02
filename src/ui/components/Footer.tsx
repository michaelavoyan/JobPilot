export function Footer() {
  return (
    <footer className="site-footer">
      <span>© {new Date().getFullYear()} Michael Avoyan</span>
      <div className="links">
        <a href="https://github.com/michaelavoyan" target="_blank" rel="noreferrer noopener">
          GitHub
        </a>
        <a
          href="https://www.linkedin.com/in/michael-avoyan/"
          target="_blank"
          rel="noreferrer noopener"
        >
          LinkedIn
        </a>
      </div>
    </footer>
  );
}
