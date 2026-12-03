import json
import os
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(error.stack or str(error)))
    root = os.environ.get("WUWA_MAP_SMOKE_URL", "http://127.0.0.1:8787/wuwa-map/")
    page.goto(root, wait_until="domcontentloaded", timeout=60000)
    page.locator("#map").wait_for(timeout=30000)
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except Exception:
        pass

    page.locator("#map-pip-trigger").click()
    page.wait_for_function(
        "() => documentPictureInPicture.window?.document.querySelector('#map')",
        timeout=10000,
    )
    marker_result = page.evaluate(
        """async () => {
          const pipDocument = documentPictureInPicture.window.document;
          const markers = pipDocument.querySelectorAll('.leaflet-marker-icon').length;
          const progress = pipDocument.querySelector('#progress-percentage');
          const before = Number.parseInt(progress?.textContent ?? '0', 10);
          pipDocument.querySelector('.leaflet-marker-icon')?.click();
          const popup = Boolean(pipDocument.querySelector('.leaflet-popup'));
          pipDocument.querySelector('.marker-toggle')?.click();
          await new Promise((resolve) => setTimeout(resolve, 150));
          const after = Number.parseInt(progress?.textContent ?? '0', 10);
          return { markers, popup, progressBefore: before, progressAfter: after };
        }"""
    )

    drag_result = page.evaluate(
        """() => {
          const pipDocument = documentPictureInPicture.window.document;
          const container = pipDocument.querySelector('#map');
          const pane = pipDocument.querySelector('.leaflet-map-pane');
          const before = pane.style.transform;
          container.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true, button: 0, buttons: 1, clientX: 100, clientY: 100,
          }));
          pipDocument.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, button: 0, buttons: 1, clientX: 180, clientY: 150,
          }));
          const afterMove = pane.style.transform;
          pipDocument.dispatchEvent(new MouseEvent('mouseup', {
            bubbles: true, button: 0, buttons: 0, clientX: 180, clientY: 150,
          }));
          return { before, afterMove, changed: before !== afterMove };
        }"""
    )
    page.wait_for_timeout(150)
    drag_errors = list(errors)
    print(json.dumps({"pan": drag_result, "page_errors_during_pan": drag_errors}, ensure_ascii=False), flush=True)
    assert drag_result["changed"], "Dragging in PiP should pan the map."
    assert not any("baseVal" in error for error in drag_errors), (
        "Dragging in PiP should not trigger Leaflet SVG class errors."
    )

    page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#map-switch-trigger').click()"
    )
    page.wait_for_function(
        "() => documentPictureInPicture.window?.document.querySelector('#map-switch-dialog')?.open",
        timeout=10000,
    )
    map_title_before = page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#map-title').textContent"
    )
    map_selected = page.evaluate(
        """() => {
          const pipDocument = documentPictureInPicture.window.document;
          const selectOtherMap = () => {
            const option = [...pipDocument.querySelectorAll('#map-atlas-list .map-atlas-option')]
              .find((entry) => entry.getAttribute('aria-pressed') !== 'true');
            option?.click();
            return Boolean(option);
          };
          if (selectOtherMap()) return true;
          const realmCount = pipDocument.querySelectorAll('#map-realm-list .map-realm-option').length;
          for (let realmIndex = 0; realmIndex < realmCount; realmIndex += 1) {
            const realm = pipDocument.querySelectorAll('#map-realm-list .map-realm-option')[realmIndex];
            if (realm?.getAttribute('aria-pressed') !== 'true') realm?.click();
            if (selectOtherMap()) return true;
            const sectionCount = pipDocument.querySelectorAll('#map-realm-list .map-state-option').length;
            for (let sectionIndex = 0; sectionIndex < sectionCount; sectionIndex += 1) {
              const section = pipDocument.querySelectorAll('#map-realm-list .map-state-option')[sectionIndex];
              if (section?.getAttribute('aria-pressed') !== 'true') section?.click();
              if (selectOtherMap()) return true;
            }
          }
          return false;
        }"""
    )
    assert map_selected, "Expected another map to be selectable in the PiP map switcher."
    page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#confirm-map-switch').click()"
    )
    page.wait_for_function(
        """() => {
          const pipDocument = documentPictureInPicture.window?.document;
          return pipDocument && !pipDocument.querySelector('#map-switch-dialog')?.open &&
            pipDocument.querySelectorAll('.map-stage .leaflet-marker-icon').length > 0;
        }""",
        timeout=10000,
    )
    map_after_switch = page.evaluate(
        "() => documentPictureInPicture.window.document.querySelectorAll('.map-stage .leaflet-marker-icon').length"
    )
    map_title_after = page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#map-title').textContent"
    )
    map_switch_kept_pip_open = page.evaluate(
        "() => Boolean(documentPictureInPicture.window?.document.querySelector('#map'))"
    )

    page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#map-pip-trigger').click()"
    )
    page.wait_for_function("() => !documentPictureInPicture.window", timeout=10000)
    restored_map = page.locator(".map-stage #map").count() == 1

    page.locator("#map-pip-trigger").click()
    page.wait_for_function(
        "() => documentPictureInPicture.window?.document.querySelector('#map')",
        timeout=10000,
    )
    page.evaluate(
        "() => documentPictureInPicture.window.document.querySelector('#map-switch-trigger').click()"
    )
    page.wait_for_function(
        "() => documentPictureInPicture.window?.document.querySelector('#map-switch-dialog')?.open",
        timeout=10000,
    )
    page.evaluate("() => documentPictureInPicture.window.close()")
    page.wait_for_function("() => !documentPictureInPicture.window", timeout=10000)
    page.wait_for_function(
        "() => document.querySelector('#map-switch-dialog')?.open",
        timeout=10000,
    )
    switcher_restored_after_pip_close = page.locator("#map-switch-dialog").evaluate(
        "dialog => dialog.open"
    )
    page.locator("#map-switch-dialog button.secondary-button[value='cancel']").click()
    page.wait_for_function(
        "() => !document.querySelector('#map-switch-dialog').open",
        timeout=10000,
    )

    result = {
        "markers": marker_result["markers"],
        "marker_popup_opened": marker_result["popup"],
        "progress_before": marker_result["progressBefore"],
        "progress_after": marker_result["progressAfter"],
        "pan_changed_transform": drag_result["changed"],
        "page_errors_during_pan": drag_errors,
        "map_switch_kept_pip_open": map_switch_kept_pip_open,
        "map_switch_changed_map": map_title_after != map_title_before,
        "markers_after_switch": map_after_switch,
        "map_restored_after_pip_close": restored_map,
        "switcher_restored_after_pip_close": switcher_restored_after_pip_close,
    }
    print(json.dumps(result, ensure_ascii=False))

    assert marker_result["markers"] > 0, "PiP map should render markers."
    assert marker_result["popup"], "Clicking a marker in PiP should open its popup."
    assert marker_result["progressAfter"] > marker_result["progressBefore"], (
        "Marking an item in PiP should update progress."
    )
    assert drag_result["changed"], "Dragging in PiP should pan the map."
    assert not any("baseVal" in error for error in drag_errors), (
        "Dragging in PiP should not trigger Leaflet SVG class errors."
    )
    assert map_switch_kept_pip_open, "Switching maps should keep the PiP window open."
    assert map_title_after != map_title_before, "The PiP map switcher should change the selected map."
    assert map_after_switch > 0, "Switching maps in PiP should render markers."
    assert restored_map, "Closing PiP should restore the map to the main page."
    assert switcher_restored_after_pip_close, (
        "Closing PiP with the map switcher open should restore the dialog in the main page."
    )
    assert not errors, "The PiP smoke flow should not produce page errors."

    browser.close()
