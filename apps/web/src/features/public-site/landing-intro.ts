// The shell owns this layer so it survives the switch from static HTML to React.
let started = false;

export function startLandingIntro() {
  if (started || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  started = true;
  const curtain = document.createElement("div");
  curtain.className = "landing-curtain";
  curtain.setAttribute("aria-hidden", "true");
  const mark = document.createElement("img");
  mark.src = "/icon.svg";
  mark.alt = "";
  curtain.append(mark);
  document.body.append(curtain);

  return async (ready: Promise<unknown>) => {
    try {
      const { animate } = await import("motion/mini");
      if (!curtain.isConnected) return;
      await animate(
        mark,
        {
          opacity: [0, 1],
          transform: [
            "translateY(7px) scale(.82)",
            "translateY(-3px) scale(1.04)",
            "translateY(0) scale(1)",
          ],
        },
        { duration: 0.32 },
      );
      const pulse = animate(
        mark,
        { transform: ["scale(1)", "scale(1.045)", "scale(1)"] },
        { duration: 1.15, repeat: Infinity },
      );
      await ready;
      pulse.stop();
      if (!curtain.isConnected) return;
      // Zoom into the white left stroke of the production glyph.
      mark.style.transformOrigin = "36.7% 52%";
      const zoom = Math.max(window.innerWidth, window.innerHeight) / 2;
      animate(curtain, { backgroundColor: "#ffffff" }, { duration: 0.34 });
      await animate(
        mark,
        {
          transform: ["scale(1)", "scale(.98)", `scale(${zoom})`],
          opacity: [1, 1, 0],
          filter: ["blur(0px)", "blur(0px)", "blur(1.5px)"],
        },
        { duration: 0.42, times: [0, 0.12, 1], ease: "easeIn" },
      );
      document.querySelector(".public-landing")?.setAttribute("data-revealing", "");
      await animate(curtain, { opacity: 0 }, { duration: 0.26 });
    } finally {
      curtain.remove();
      window.dispatchEvent(new Event("nohmi:landing-ready"));
    }
  };
}

export function heroReady(root: ParentNode) {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => {
      // Flush the first layout so newly used fonts enter the document font set.
      root.querySelector(".site-hero-title")?.getBoundingClientRect();
      const stageImages = root.querySelectorAll<HTMLImageElement>(".site-stage img");
      void Promise.allSettled([
        document.fonts?.ready,
        ...Array.from(stageImages, (image) => image.decode?.()),
      ]).then(() => resolve());
    }),
  );
}
