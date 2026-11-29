// SPDX-License-Identifier: GPL-3.0-only
// Runs before the plugin code is loaded. Fakes the Steam setting the plugin reads its language from:
// ?lang=english shows another language.
const requested = new URLSearchParams(window.location.search).get("lang") ?? "koreana";
(window as any).LocalizationManager = { m_rgLocalesToUse: [requested] };
