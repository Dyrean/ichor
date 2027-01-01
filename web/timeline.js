// Use transcript keys so expanding a tool group never changes a turn's destination.
export function conversationTurns(parts) {
  const turns = [];
  let turn;
  for (const part of parts) {
    if (part.prompt !== undefined) {
      turn = { key: part.key, prompt: part.prompt, reply: "" };
      turns.push(turn);
    } else if (turn && part.reply) {
      // Prefer the answer after the tools to earlier progress updates.
      turn.reply = part.reply;
    }
  }
  return turns;
}

export function excerpt(text) {
  return text.slice(0, 600).replace(/^\s{0,3}(?:#{1,6}|>|[-*])\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|```\w*|`/g, "").replace(/\s+/g, " ").trim();
}

export function conversationTimeline(area, scroll, rail, preview, onNavigate) {
  let turns = [], current = -1, hovered = -1, thread, frame;
  const buttons = rail.children;
  function hide() {
    buttons[hovered]?.removeAttribute("aria-describedby");
    hovered = -1;
    preview.hidden = true;
  }
  function show(i) {
    const turn = turns[i];
    if (!turn) return hide();
    if (i !== hovered) buttons[hovered]?.removeAttribute("aria-describedby");
    hovered = i;
    preview.firstElementChild.textContent = excerpt(turn.prompt);
    preview.lastElementChild.textContent = excerpt(turn.reply);
    preview.hidden = false;
    buttons[i].setAttribute("aria-describedby", preview.id);
    const mark = buttons[i].getBoundingClientRect();
    const y = mark.top - area.getBoundingClientRect().top + mark.height / 2;
    const half = preview.offsetHeight / 2 + 5;
    preview.style.top = Math.max(half, Math.min(area.clientHeight - half, y)) + "px";
  }
  function reveal(i) {
    const button = buttons[i];
    if (!button) return;
    const top = button.offsetTop - rail.scrollTop;
    if (top < 0 || top + button.offsetHeight > rail.clientHeight)
      rail.scrollTop = button.offsetTop - (rail.clientHeight - button.offsetHeight) / 2;
  }
  function tabStop(button) {
    const old = rail.querySelector('[tabindex="0"]');
    if (old !== button) {
      if (old) old.tabIndex = -1;
      if (button) button.tabIndex = 0;
    }
  }
  function track() {
    frame = 0;
    if (rail.hidden || !scroll.clientHeight) return;
    const top = scroll.getBoundingClientRect().top + 40;
    let lo = 0, hi = turns.length;
    if (scroll.scrollTop > 0 && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2) lo = hi - 1;
    else while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (turns[mid].node.getBoundingClientRect().top <= top) lo = mid;
      else hi = mid;
    }
    if (lo !== current) {
      buttons[current]?.removeAttribute("aria-current");
      current = lo;
      buttons[lo].setAttribute("aria-current", "location");
      if (!rail.contains(document.activeElement)) {
        tabStop(buttons[lo]);
        if (hovered < 0) reveal(lo);
      }
    }
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(track); }
  const resize = new ResizeObserver(schedule);
  resize.observe(scroll);
  resize.observe(scroll.firstElementChild);
  scroll.addEventListener("scroll", schedule);
  rail.addEventListener("pointerleave", hide);
  rail.addEventListener("focusout", (event) => {
    hide();
    if (!rail.contains(event.relatedTarget)) tabStop(buttons[current]);
  });
  rail.addEventListener("scroll", () => {
    if (rail.contains(document.activeElement) && hovered >= 0) show(hovered);
    else hide();
  });
  rail.onkeydown = (event) => {
    const i = Number(event.target.dataset.turn);
    if (event.key === "Escape") { hide(); event.stopPropagation(); return; }
    const next = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: turns.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    if (!buttons[next]) return;
    tabStop(buttons[next]);
    reveal(next);
    buttons[next].focus({ preventScroll: true });
  };
  function marker(i) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.turn = i;
    b.tabIndex = -1;
    b.onpointerenter = (e) => { if (e.pointerType !== "touch") show(i); };
    b.onfocus = () => { tabStop(b); show(i); };
    b.onclick = () => {
      hide();
      const offset = turns[i].node.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      const top = Math.max(0, Math.min(scroll.scrollHeight - scroll.clientHeight, scroll.scrollTop + offset - 32));
      onNavigate(top);
      scroll.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    };
    return b;
  }
  return (id, parts, nodes) => {
    const next = conversationTurns(parts);
    if (thread !== id || turns.some((t, i) => t.key !== next[i]?.key || t.prompt !== next[i]?.prompt)) {
      hide();
      rail.replaceChildren();
      current = -1;
      thread = id;
    }
    turns = next;
    rail.hidden = turns.length < 2;
    if (rail.hidden) return;
    turns.forEach((turn, i) => {
      turn.node = nodes.get(turn.key).node;
      if (buttons[i]) return;
      const b = marker(i);
      b.setAttribute("aria-label", `Turn ${i + 1}, ${excerpt(turn.prompt).slice(0, 120)}`);
      rail.append(b);
    });
    if (hovered >= 0) show(hovered);
    schedule();
  };
}
