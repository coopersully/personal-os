(() => {
  if ("IntersectionObserver" in window) {
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (!motion.matches) continue;
        const elements = [target, ...target.querySelectorAll("[data-figure-step]")];
        elements.forEach((element, index) => {
          element.animate(
            [
              { opacity: 0, translate: "0 8px" },
              { opacity: 1, translate: "0 0" },
            ],
            {
              duration: 480,
              delay: index * 90,
              easing: "cubic-bezier(.2,.7,.25,1)",
              fill: "backwards",
            },
          );
        });
      }
    });
    for (const figure of document.querySelectorAll(".manifesto-figure")) observer.observe(figure);
  }

  for (const trigger of document.querySelectorAll(".manifesto-tool")) {
    const detail = trigger.popoverTargetElement;
    if (!detail) continue;
    trigger.removeAttribute("title");
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      detail.style.left =
        Math.max(8, Math.min(rect.left, innerWidth - detail.offsetWidth - 8)) + "px";
      detail.style.top =
        (rect.bottom + detail.offsetHeight + 12 <= innerHeight
          ? rect.bottom + 4
          : rect.top - detail.offsetHeight - 4) + "px";
    };
    detail.addEventListener("toggle", () => {
      if (detail.matches(":popover-open")) {
        place();
        window.addEventListener("scroll", place, true);
        window.addEventListener("resize", place);
      } else {
        window.removeEventListener("scroll", place, true);
        window.removeEventListener("resize", place);
      }
    });
    trigger.parentElement.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") {
        detail.showPopover();
        place();
      }
    });
    trigger.parentElement.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") detail.hidePopover();
    });
  }
})();
