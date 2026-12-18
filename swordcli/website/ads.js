(() => {
  const config = window.SWORDHALL_AD_CONFIG;
  if (!config || config.enabled !== true) return;

  const publisherId = String(config.publisherId || "").trim();
  if (!/^ca-pub-\\d{16}$/.test(publisherId)) return;

  const placements = Array.from(document.querySelectorAll("[data-swordhall-ad]"))
    .map((host) => ({
      host,
      slot: String((config.slots || {})[host.dataset.swordhallAd] || "").trim()
    }))
    .filter((item) => /^\\d{5,}$/.test(item.slot));

  if (!placements.length) return;

  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(publisherId);

  script.onload = () => {
    placements.forEach(({ host, slot }) => {
      const unit = document.createElement("ins");
      unit.className = "adsbygoogle";
      unit.style.display = "block";
      unit.setAttribute("data-ad-client", publisherId);
      unit.setAttribute("data-ad-slot", slot);
      unit.setAttribute("data-ad-format", "auto");
      unit.setAttribute("data-full-width-responsive", "true");
      host.replaceChildren(unit);
      const frame = host.closest(".ad-placement");
      if (frame) frame.hidden = false;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (error) {
        console.warn("Sword Hall ad placement was not accepted by AdSense.", error);
        if (frame) frame.hidden = true;
      }
    });
  };

  script.onerror = () => {
    console.warn("AdSense could not be loaded; ad placements remain hidden.");
  };

  document.head.appendChild(script);
})();
