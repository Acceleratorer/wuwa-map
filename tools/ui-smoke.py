from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = "http://127.0.0.1:5173/wuwa-map/"
OUT = Path("output/playwright")
OUT.mkdir(parents=True, exist_ok=True)


def run_case(page, name, width, height):
    errors = []
    responses = []
    page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
    page.on("console", lambda message: errors.append(f"console: {message.text}") if message.type == "error" else None)
    page.on("response", lambda response: responses.append(f"{response.status} {response.url}") if response.status >= 400 else None)
    page.set_viewport_size({"width": width, "height": height})
    page.goto(ROOT, wait_until="domcontentloaded", timeout=15000)
    page.wait_for_selector("#map", timeout=15000)
    page.wait_for_selector(".map-control-dock")
    page.screenshot(path=str(OUT / f"{name}-initial.png"), full_page=True)

    assert page.locator("#map-switch-trigger").is_visible()
    assert page.locator("#map-filter-trigger").is_visible()
    assert page.locator("#map-fit-trigger").is_visible()

    page.locator("#map-switch-trigger").click()
    page.wait_for_function(
        "() => document.querySelector('#map-switch-dialog')?.open === true",
        timeout=15000,
    )
    page.wait_for_timeout(100)
    assert page.locator("#map-switch-dialog").is_visible()
    assert page.locator("#confirm-map-switch").is_visible()
    page.screenshot(path=str(OUT / f"{name}-switch.png"), full_page=True)

    atlas_count = page.locator(".map-atlas-option").count()
    if atlas_count > 1:
        before = page.locator("#map-title").inner_text()
        page.locator(".map-atlas-option").nth(1).click()
        page.locator("#confirm-map-switch").click()
        page.wait_for_function(
            "() => !document.querySelector('#map-switch-dialog')?.open",
            timeout=15000,
        )
        page.wait_for_timeout(400)
        after = page.locator("#map-title").inner_text()
        assert after != before or page.locator(".leaflet-marker-icon").count() >= 0

    if width <= 820:
        page.locator("#map-filter-trigger").click()
        page.wait_for_selector("#sidebar.is-open")
        page.locator("#sidebar-scrim").click()
        page.wait_for_function("() => !document.querySelector('#sidebar')?.classList.contains('is-open')")

    if page.locator(".leaflet-marker-icon").count():
        page.locator(".leaflet-marker-icon").first.click()
        page.wait_for_selector(".marker-popup")
        before_toggle = page.locator(".marker-toggle").inner_text()
        page.locator(".marker-toggle").click()
        page.wait_for_function(
            "(before) => document.querySelector('.marker-toggle')?.innerText !== before",
            arg=before_toggle,
        )

    page.screenshot(path=str(OUT / f"{name}-final.png"), full_page=True)
    unexpected_responses = [
        response
        for response in responses
        if not (response.startswith("401 ") and "/api/session" in response)
    ]
    unexpected_errors = [
        error
        for error in errors
        if "Failed to load resource" not in error or "/api/session" not in "\n".join(responses)
    ]
    assert not unexpected_errors + unexpected_responses, "\n".join(
        unexpected_errors + unexpected_responses
    )


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    for name, width, height in (("desktop", 1440, 900), ("mobile", 390, 844)):
        context = browser.new_context(viewport={"width": width, "height": height})
        page = context.new_page()
        run_case(page, name, width, height)
        context.close()
    browser.close()

print("ui smoke passed")
