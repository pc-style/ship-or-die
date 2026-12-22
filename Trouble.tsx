import { Component, useEffect, useRef, type ReactNode } from "react";
import { landscape } from "./landscape";
import { measure } from "./measure";
import "./home.css";
import "./trouble.css";

function Scene({
  failed = false,
  title,
  text,
  children,
}: {
  failed?: boolean;
  title: string;
  text: ReactNode;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const resize = new ResizeObserver(() => landscape(canvas.current!));
    resize.observe(canvas.current!);
    return () => resize.disconnect();
  }, []);
  return (
    <main className="panorama trouble">
      <title>{`${title} · Ship or Die`}</title>
      <canvas ref={canvas} aria-hidden="true" />
      <header>
        <a className="brand" href="/">
          <img src="/skull.svg" alt="" />
          Ship or Die
        </a>
        <nav>
          <a href="/runs">Compete</a>
          <a href="/ocean">Ocean</a>
          <a href="/startups">Startups</a>
          <a className="login" href="/island">
            My island
          </a>
        </nav>
      </header>
      <img
        className="island"
        src={failed ? "/island-2.png" : "/island-3.png"}
        alt={
          failed
            ? "A dying tree and a dark cabin"
            : "A crumbling island with a bare tree and an abandoned cabin"
        }
      />
      <section role={failed ? "alert" : undefined}>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="ways">{children}</div>
      </section>
    </main>
  );
}

export function NotFound({
  title = "This island is gone",
  text = "This page doesn’t exist or has moved. Check the address.",
  children = <a href="/ocean">Explore the ocean</a>,
}: {
  title?: string;
  text?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Scene title={title} text={text}>
      <a className="main" href="/">
        Back to home
      </a>
      {children}
    </Scene>
  );
}

export function Trouble({
  title = "Something went wrong",
  text = "Try again in a moment.",
  retry = () => location.reload(),
}: {
  title?: string;
  text?: ReactNode;
  retry?: () => void;
}) {
  return (
    <Scene failed title={title} text={text}>
      <button className="main" onClick={retry}>
        Try again
      </button>
      <a href="/">Back to home</a>
    </Scene>
  );
}

export class Crash extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    measure("client_error");
  }
  render() {
    return this.state.failed ? (
      <Trouble text="This page stopped working. Reload it to try again." />
    ) : (
      this.props.children
    );
  }
}
