(() => {
    const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    const makeLayer = className => {
        const layer = document.createElement("div");
        layer.className = className;
        layer.setAttribute("aria-hidden", "true");
        document.body.append(layer);
        return layer;
    };
    const trails = [makeLayer("pointer-trail"), makeLayer("pointer-trail pointer-trail-far")];
    const dot = makeLayer("pointer-dot");
    const ripple = makeLayer("pointer-ripple");
    const positions = trails.map(() => ({ x: 0, y: 0 }));
    let x = 0, y = 0, frame = 0, visible = false, pressed = false, pulse;
    let lastFrameTime = 0;

    function place(layer, px, py, extra = "") {
        layer.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%) ${extra}`;
    }

    function drawTrail(time) {
        frame = 0;
        const elapsed = lastFrameTime ? Math.min(time - lastFrameTime, 50) : 16.7;
        const ease = 1 - Math.exp(-elapsed / 28);
        lastFrameTime = time;
        let unsettled = false;
        positions.forEach((point, index) => {
            const target = index ? positions[index - 1] : { x, y };
            const dx = target.x - point.x, dy = target.y - point.y;
            const distance = Math.hypot(dx, dy);
            point.x += dx * ease;
            point.y += dy * ease;
            if (distance < .2) { point.x = target.x; point.y = target.y; }
            else unsettled = true;
            place(trails[index], point.x, point.y, `rotate(${Math.atan2(dy, dx)}rad) scaleX(${1 + Math.min(distance / 22, 1.5)})`);
        });
        if (unsettled && visible) frame = requestAnimationFrame(drawTrail);
        else lastFrameTime = 0;
    }

    function hide() {
        visible = false;
        pressed = false;
        root.classList.remove("custom-cursor");
        cancelAnimationFrame(frame);
        frame = 0;
        lastFrameTime = 0;
        pulse?.cancel();
    }

    function move(event) {
        if (!finePointer.matches || event.pointerType !== "mouse") { hide(); return; }
        if (event.target instanceof Element && event.target.closest("iframe")) { hide(); return; }
        x = event.clientX;
        y = event.clientY;
        if (!visible) {
            positions.forEach(point => { point.x = x; point.y = y; });
            trails.forEach(layer => place(layer, x, y));
        }
        visible = true;
        root.classList.add("custom-cursor");
        place(dot, x, y, pressed ? "scale(.75)" : "scale(1)");
        if (!reducedMotion.matches && !frame) frame = requestAnimationFrame(drawTrail);
    }

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        move(event);
        if (!visible) return;
        pressed = true;
        place(dot, x, y, "scale(.75)");
        pulse?.cancel();
        if (reducedMotion.matches) return;
        place(ripple, x, y);
        const base = ripple.style.transform;
        pulse = ripple.animate([
            { transform: `${base} scale(1)`, opacity: .75 },
            { transform: `${base} scale(3.8)`, opacity: 0 }
        ], { duration: 380, easing: "cubic-bezier(.2,.7,.3,1)" });
    }, { passive: true });
    document.addEventListener("pointerup", () => {
        pressed = false;
        if (visible) place(dot, x, y, "scale(1)");
    }, { passive: true });
    root.addEventListener("pointerleave", hide);
    document.addEventListener("pointercancel", hide);
    document.addEventListener("keydown", hide);
    document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); });
    window.addEventListener("blur", hide);
    window.addEventListener("pagehide", hide);
    finePointer.addEventListener("change", hide);
    reducedMotion.addEventListener("change", hide);
})();
