// Portfolio interactions. Content stays fully visible without JS:
// animation states only apply once the `js` class is on <html>.
(() => {
    const root = document.documentElement;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.classList.add('js');
    if (reduceMotion) root.classList.add('reduce-motion');

    /* ---------- Mobile navigation ---------- */
    const navToggle = document.querySelector('.nav-toggle');
    const navMenu = document.querySelector('.nav-menu');
    const setMenu = (open) => {
        navMenu.classList.toggle('open', open);
        navToggle.setAttribute('aria-expanded', String(open));
        navToggle.textContent = open ? 'Close' : 'Menu';
    };
    if (navToggle && navMenu) {
        navToggle.addEventListener('click', () => setMenu(!navMenu.classList.contains('open')));
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && navMenu.classList.contains('open')) { setMenu(false); navToggle.focus(); }
        });
    }

    /* ---------- Scroll progress + nav that tucks away on scroll down ---------- */
    const nav = document.querySelector('.site-nav');
    const progress = document.createElement('div');
    progress.className = 'scroll-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.appendChild(progress);
    let lastY = window.scrollY;
    let ticking = false;
    const onScroll = () => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        progress.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
        const menuOpen = navMenu && navMenu.classList.contains('open');
        if (nav && !menuOpen) nav.classList.toggle('nav-hidden', y > lastY && y > 160);
        lastY = y;
        ticking = false;
    };
    window.addEventListener('scroll', () => {
        if (!ticking) { requestAnimationFrame(onScroll); ticking = true; }
    }, { passive: true });
    // Show the nav again when keyboard focus moves into it.
    if (nav) nav.addEventListener('focusin', () => nav.classList.remove('nav-hidden'));
    onScroll();

    /* ---------- Headline: words rise in one by one ---------- */
    document.querySelectorAll('.split').forEach((el) => {
        const text = el.textContent.trim();
        el.setAttribute('aria-label', text);
        el.innerHTML = text.split(/\s+/).map((word, i) =>
            `<span class="word" aria-hidden="true"><span style="--w:${i}">${word}</span></span>`
        ).join(' ');
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-in')));
    });

    /* ---------- Count-up numbers ---------- */
    const countUp = (el) => {
        const target = Number(el.dataset.count);
        const suffix = el.dataset.suffix || '';
        if (reduceMotion) { el.textContent = target + suffix; return; }
        const start = performance.now();
        const duration = 1400;
        const step = (now) => {
            const t = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = Math.round(target * eased) + suffix;
            if (t < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    };

    /* ---------- Reveal on scroll ---------- */
    const revealables = document.querySelectorAll('[data-reveal], [data-count]');
    if ('IntersectionObserver' in window && !reduceMotion) {
        // Fully clipped elements (the "wipe" headings) never report as intersecting,
        // so those are observed through their parent instead.
        const targetFor = new Map();
        const io = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const els = targetFor.get(entry.target) || [];
                els.forEach((el) => {
                    el.classList.add('is-visible');
                    if (el.dataset.count) countUp(el);
                    el.querySelectorAll('[data-count]').forEach(countUp);
                });
                io.unobserve(entry.target);
            });
        }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
        revealables.forEach((el) => {
            if (el.dataset.count && el.closest('[data-reveal]')) return; // parent handles it
            const watch = el.dataset.reveal === 'wipe' ? el.parentElement : el;
            if (!targetFor.has(watch)) { targetFor.set(watch, []); io.observe(watch); }
            targetFor.get(watch).push(el);
        });
    } else {
        revealables.forEach((el) => el.classList.add('is-visible'));
    }

    /* ---------- Project filters ---------- */
    const filterButtons = document.querySelectorAll('[data-filter]');
    const projects = document.querySelectorAll('.project[data-cat]');
    const status = document.getElementById('filter-status');
    filterButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const cat = btn.dataset.filter;
            filterButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
            let shown = 0;
            projects.forEach((p) => {
                const match = cat === 'all' || p.dataset.cat.split(' ').includes(cat);
                p.hidden = !match;
                if (match) {
                    shown += 1;
                    p.classList.remove('is-visible', 'pop');
                    void p.offsetWidth; // restart the entrance animation
                    p.classList.add('is-visible', 'pop');
                }
            });
            if (status) status.textContent = `Showing ${shown} project${shown === 1 ? '' : 's'}.`;
        });
    });

    /* ---------- Hero: 3D wave terrain of points, drawn with a perspective projection ---------- */
    const canvas = document.querySelector('.field');
    if (canvas && canvas.getContext) {
        const ctx = canvas.getContext('2d');
        const stage = canvas.parentElement;
        const COLS = 64, ROWS = 34;          // grid resolution
        const SPAN_X = 1800, SPAN_Z = 1400;  // world size of the terrain
        let w = 0, h = 0, dpr = 1, running = false, frame = 0;
        // Camera tilt eases toward the pointer; ripple centre follows it on the terrain.
        const cam = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0 };
        const ripple = { x: 0, z: 0, strength: 0, target: 0 };
        const pointer = { sx: 0, sy: 0, active: false }; // cursor position on the canvas

        const resize = () => {
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            w = stage.clientWidth; h = stage.clientHeight;
            canvas.width = w * dpr; canvas.height = h * dpr;
            canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (!running) draw(0);
        };

        const draw = (time) => {
            const t = reduceMotion ? 0 : time / 1000;
            cam.yaw += (cam.tYaw - cam.yaw) * 0.05;
            cam.pitch += (cam.tPitch - cam.pitch) * 0.05;
            ripple.strength += (ripple.target - ripple.strength) * 0.06;
            ctx.clearRect(0, 0, w, h);

            const focal = Math.min(w, 1200) * 0.9;
            const camY = -260, camZ = -120;           // camera above and behind the near edge
            const horizon = h * 0.52;
            const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
            const tilt = 0.32 + cam.pitch;            // camera looks slightly down
            const cp = Math.cos(tilt), sp = Math.sin(tilt);
            // Track the terrain point drawn nearest the cursor, so the ripple lands right under it.
            let nearest = { d: Infinity, x: 0, z: 0 };

            for (let r = 0; r < ROWS; r++) {
                const z0 = (r / (ROWS - 1)) * SPAN_Z;
                for (let c = 0; c < COLS; c++) {
                    const x0 = (c / (COLS - 1) - 0.5) * SPAN_X;
                    // Rolling hills: two travelling waves plus the pointer ripple.
                    let y = Math.sin(x0 * 0.004 + t * 0.8) * 38 + Math.cos(z0 * 0.006 - t * 0.6) * 30;
                    let glow = 0; // how strongly the cursor ripple touches this point (0..1)
                    if (ripple.strength > 0.01) {
                        const d = Math.hypot(x0 - ripple.x, z0 - ripple.z);
                        y += Math.sin(d * 0.03 - t * 4) * 60 * ripple.strength * Math.exp(-d / 260);
                        glow = ripple.strength * Math.exp(-d / 90);
                    }
                    // Rotate around the vertical axis (yaw), then tilt (pitch).
                    let x = x0 * cy - z0 * sy * 0.15;
                    let z = z0 * cy + x0 * sy * 0.15;
                    let yy = y - camY;
                    let zz = z - camZ;
                    const y2 = yy * cp - zz * sp;
                    const z2 = yy * sp + zz * cp;
                    if (z2 <= 40) continue;
                    const scale = focal / z2;
                    const px = w / 2 + x * scale;
                    const py = horizon + y2 * scale;
                    if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;
                    if (pointer.active) {
                        const dd = (px - pointer.sx) ** 2 + (py - pointer.sy) ** 2;
                        if (dd < nearest.d) nearest = { d: dd, x: x0, z: z0 };
                    }
                    // Nearer points are larger and darker; distant ones fade into the page.
                    const depth = 1 - r / ROWS;
                    const alpha = Math.min(0.45, 0.05 + depth * 0.45 * Math.min(1, scale * 1.4)) * Math.min(1, Math.max(0, (py - horizon * 0.55) / 120));
                    // Points under the ripple glow in the signal orange.
                    ctx.fillStyle = glow > 0.25
                        ? `rgba(242,90,20,${Math.min(0.9, alpha + glow * 0.6).toFixed(3)})`
                        : `rgba(0,0,0,${alpha.toFixed(3)})`;
                    const size = Math.min(2.6, Math.max(0.6, scale * 1.8));
                    ctx.fillRect(px - size / 2, py - size / 2, size, size);
                }
            }
            // Move the ripple to the point under the cursor; fade it when the cursor is off the terrain.
            if (pointer.active && nearest.d < 90 * 90) { ripple.x = nearest.x; ripple.z = nearest.z; ripple.target = 1; }
            else ripple.target = 0;
        };

        const loop = (time) => { draw(time); frame = requestAnimationFrame(loop); };
        const start = () => { if (!running && !reduceMotion) { running = true; frame = requestAnimationFrame(loop); } };
        const stop = () => { running = false; cancelAnimationFrame(frame); };

        stage.addEventListener('pointermove', (e) => {
            const rect = stage.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / rect.width - 0.5;   // -0.5 .. 0.5
            const ny = (e.clientY - rect.top) / rect.height - 0.5;
            cam.tYaw = nx * 0.35;
            cam.tPitch = ny * 0.12;
            pointer.sx = e.clientX - rect.left;
            pointer.sy = e.clientY - rect.top;
            pointer.active = true;
        });
        stage.addEventListener('pointerleave', () => { cam.tYaw = 0; cam.tPitch = 0; pointer.active = false; ripple.target = 0; });

        if ('IntersectionObserver' in window) {
            new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop())).observe(stage);
        } else { start(); }
        document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
        let resizeTimer;
        window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
        resize();
    }

    /* ---------- Drone survey field: 10 x 10 crop plots, height = vigour, hot = flagged zone ---------- */
    document.querySelectorAll('[data-survey]').forEach((plane) => {
        const N = 10;
        const hot = new Set(['2,6', '3,6', '2,7', '3,7', '4,7', '7,2', '7,3', '6,3']);
        const frag = document.createDocumentFragment();
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const isHot = hot.has(`${r},${c}`);
                const h = isHot
                    ? 0.1 + ((r + c) % 2) * 0.06
                    : Math.min(1, Math.max(0.22, 0.58 + 0.24 * Math.sin(c * 0.8 + r * 0.35) + 0.16 * Math.cos(r * 0.9 - c * 0.4)));
                const cell = document.createElement('span');
                cell.className = isHot ? 'cell hot' : 'cell';
                cell.style.setProperty('--h', h.toFixed(3));
                cell.style.setProperty('--d', `${(0.3 + (r / (N - 1)) * 1.8).toFixed(2)}s`);
                cell.appendChild(document.createElement('i'));
                frag.appendChild(cell);
            }
        }
        const scan = document.createElement('span');
        scan.className = 'survey-scan';
        frag.appendChild(scan);
        plane.appendChild(frag);
    });

    /* ---------- Scroll depth: windows lean back until they reach the middle of the screen ---------- */
    const deep = [...document.querySelectorAll('[data-depth]')];
    if (deep.length && !reduceMotion) {
        let ticking = false;
        const update = () => {
            ticking = false;
            const vh = window.innerHeight;
            deep.forEach((el) => {
                const rect = el.getBoundingClientRect();
                const p = Math.max(0, Math.min(1, (rect.top + rect.height / 2 - vh * 0.5) / (vh * 0.6)));
                el.style.setProperty('--srx', `${(p * 24).toFixed(2)}deg`);
                el.style.setProperty('--sry', `${(p * -8).toFixed(2)}deg`);
            });
        };
        window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
        window.addEventListener('resize', update);
        update();
    }

    /* ---------- 3D tilt: elements lean toward the pointer, with layered depth ---------- */
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!reduceMotion && finePointer) {
        document.querySelectorAll('[data-tilt]').forEach((el) => {
            const max = Number(el.dataset.tilt) || 8;     // degrees
            let raf = 0;
            el.addEventListener('pointermove', (e) => {
                const rect = el.getBoundingClientRect();
                const nx = (e.clientX - rect.left) / rect.width - 0.5;
                const ny = (e.clientY - rect.top) / rect.height - 0.5;
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(() => {
                    el.style.setProperty('--rx', `${(-ny * max).toFixed(2)}deg`);
                    el.style.setProperty('--ry', `${(nx * max).toFixed(2)}deg`);
                    el.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
                    el.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
                    el.classList.add('is-tilting');
                });
            });
            el.addEventListener('pointerleave', () => {
                cancelAnimationFrame(raf);
                el.style.setProperty('--rx', '0deg');
                el.style.setProperty('--ry', '0deg');
                el.classList.remove('is-tilting');
            });
        });
    }
})();
