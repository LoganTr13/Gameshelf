import { GameCardRenderer } from "./GameCardRenderer.js";

export class ShelfRenderer {

    static render(container, shelf) {

        const shelfElement = document.createElement("section");
        shelfElement.classList.add("shelf");

        shelfElement.innerHTML = `
            <div class="shelf-header">
                <h2 class="shelf-title">${shelf.title}</h2>
                <div class="shelf-controls" hidden>
                    <button type="button" class="shelf-nav shelf-nav-prev" aria-label="Página anterior">&#8249;</button>
                    <span class="shelf-page-indicator" aria-live="polite"></span>
                    <button type="button" class="shelf-nav shelf-nav-next" aria-label="Próxima página">&#8250;</button>
                </div>
            </div>
            <div class="viewport">
                <div class="shelf-games"></div>
            </div>
        `;
        const gamesContainer = shelfElement.querySelector(".shelf-games");

        shelf.games.forEach(game => {
            const gameCard = GameCardRenderer.create(game);
            gamesContainer.appendChild(gameCard);
        });
        container.appendChild(shelfElement);

        // Precisa estar no DOM para conseguir medir as capas
        this.enablePaging(shelfElement);
    }

    /**
     * Pagina os jogos da prateleira: botões, arrastar/deslizar (mouse e touch)
     * e rolagem horizontal do trackpad. Cada página começa numa capa inteira,
     * então nenhuma capa fica cortada na borda esquerda.
     */
    static enablePaging(shelfElement) {

        const viewport = shelfElement.querySelector(".viewport");
        const track = shelfElement.querySelector(".shelf-games");
        const controls = shelfElement.querySelector(".shelf-controls");
        const prevButton = shelfElement.querySelector(".shelf-nav-prev");
        const nextButton = shelfElement.querySelector(".shelf-nav-next");
        const indicator = shelfElement.querySelector(".shelf-page-indicator");

        let pageStarts = [0];   // deslocamento (px) em que cada página começa
        let currentPage = 0;

        const maxOffset = () => Math.max(0, track.scrollWidth - viewport.clientWidth);

        const setOffset = px => track.style.setProperty("--shelf-offset", `${px}px`);

        const updateControls = () => {
            const total = pageStarts.length;
            controls.hidden = total < 2;
            viewport.classList.toggle("is-pageable", total > 1);
            prevButton.disabled = currentPage === 0;
            nextButton.disabled = currentPage === total - 1;
            indicator.textContent = `${currentPage + 1} / ${total}`;
        };

        const goTo = page => {
            currentPage = Math.min(Math.max(page, 0), pageStarts.length - 1);
            setOffset(pageStarts[currentPage]);
            updateControls();
        };

        // Calcula onde cada página começa, sem cortar capas no meio
        const measurePages = () => {
            const width = viewport.clientWidth;
            const max = maxOffset();
            const trackLeft = track.getBoundingClientRect().left;
            const starts = [0];
            let start = 0;

            for (const card of track.children) {
                const style = getComputedStyle(card);
                const marginLeft = parseFloat(style.marginLeft) || 0;
                const marginRight = parseFloat(style.marginRight) || 0;
                const left = card.getBoundingClientRect().left - trackLeft - marginLeft;
                const right = left + marginLeft + card.offsetWidth + marginRight;

                if (right - start > width + 1 && left > start + 1) {
                    start = left;
                    starts.push(Math.min(left, max));
                }
            }
            return starts.filter((value, i) => i === 0 || value - starts[i - 1] > 1);
        };

        const refresh = () => {
            if (!viewport.clientWidth) return;
            const previousOffset = pageStarts[currentPage] ?? 0;
            pageStarts = measurePages();

            let page = 0;
            pageStarts.forEach((start, i) => {
                if (start <= previousOffset + 1) page = i;
            });
            goTo(page);
        };

        let refreshScheduled = false;
        const scheduleRefresh = () => {
            if (refreshScheduled) return;
            refreshScheduled = true;
            requestAnimationFrame(() => {
                refreshScheduled = false;
                refresh();
            });
        };

        // As capas mudam de largura quando carregam; remedir quando isso acontecer
        track.querySelectorAll("img").forEach(img => {
            if (!img.complete) {
                img.addEventListener("load", scheduleRefresh, { once: true });
                img.addEventListener("error", scheduleRefresh, { once: true });
            }
        });
        new ResizeObserver(scheduleRefresh).observe(viewport);
        scheduleRefresh();

        // Botões
        prevButton.addEventListener("click", () => goTo(currentPage - 1));
        nextButton.addEventListener("click", () => goTo(currentPage + 1));

        // Arrastar / deslizar (mouse, touch e caneta)
        let pointerId = null;
        let startX = 0;
        let deltaX = 0;
        let dragging = false;
        let suppressClick = false;

        const resist = (value, min, max) => {
            if (value < min) return min + (value - min) * 0.3;
            if (value > max) return max + (value - max) * 0.3;
            return value;
        };

        const endDrag = event => {
            if (pointerId === null || event.pointerId !== pointerId) return;

            if (dragging) {
                const threshold = Math.min(viewport.clientWidth * 0.15, 80);
                if (deltaX < -threshold) goTo(currentPage + 1);
                else if (deltaX > threshold) goTo(currentPage - 1);
                else goTo(currentPage);

                suppressClick = true;
                shelfElement.classList.remove("is-dragging");
                if (viewport.hasPointerCapture(pointerId)) {
                    viewport.releasePointerCapture(pointerId);
                }
            }
            pointerId = null;
            dragging = false;
        };

        viewport.addEventListener("pointerdown", event => {
            if (pageStarts.length < 2) return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            pointerId = event.pointerId;
            startX = event.clientX;
            deltaX = 0;
            dragging = false;
        });

        viewport.addEventListener("pointermove", event => {
            if (pointerId === null || event.pointerId !== pointerId) return;
            deltaX = event.clientX - startX;

            if (!dragging && Math.abs(deltaX) > 6) {
                dragging = true;
                viewport.setPointerCapture(pointerId);
                shelfElement.classList.add("is-dragging");
            }
            if (dragging) {
                const target = pageStarts[currentPage] - deltaX;
                setOffset(resist(target, 0, pageStarts[pageStarts.length - 1]));
            }
        });

        viewport.addEventListener("pointerup", endDrag);
        viewport.addEventListener("pointercancel", endDrag);

        // Evita disparar clique nas capas logo depois de um arrasto
        viewport.addEventListener("click", event => {
            if (suppressClick) {
                event.stopPropagation();
                event.preventDefault();
                suppressClick = false;
            }
        }, true);

        viewport.addEventListener("dragstart", event => event.preventDefault());

        // Rolagem horizontal do trackpad / shift + scroll
        let wheelLocked = false;
        viewport.addEventListener("wheel", event => {
            if (pageStarts.length < 2) return;
            if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;

            event.preventDefault();
            if (wheelLocked || Math.abs(event.deltaX) < 4) return;

            wheelLocked = true;
            goTo(currentPage + (event.deltaX > 0 ? 1 : -1));
            setTimeout(() => { wheelLocked = false; }, 450);
        }, { passive: false });
    }

}