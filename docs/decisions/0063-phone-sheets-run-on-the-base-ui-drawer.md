# 0063 — Phone sheets and the phone menu run on the Base UI Drawer, and fit the keyboard themselves

**Date:** 2026-12-10 · **Context:** #433, ADR 0026 · **Status:** Accepted · **Area:** design-system

The phone `Sheet`, `ConfirmSheet`, the phone menu (`MobileDrawer`) and the photo viewer's
details sheet (`MobileLightbox`) were built on `vaul`, whose last release was December 2024
and whose README says it is unmaintained.

## Decision

1. **They run on `@base-ui/react`'s Drawer.** It is maintained and covers what the phone uses:
   swipe to dismiss (down, or left for the menu), snap points on a non-modal sheet, nested
   drawers, `data-base-ui-swipe-ignore` for regions that drag themselves (the portrait crop,
   the journey map). The components keep their props, so callers don't change.
2. **The motion is the drawer default, not a copy of Vaul's.** Base UI is unstyled; the
   `.drawer-sheet`, `.drawer-left` and `.drawer-backdrop` rules in `app/globals.css` move the
   panel with Base UI's swipe and snap variables, on its documented curve. The owner chose
   this over matching Vaul's feel exactly.
3. **A close the sheet refuses is cancelled in `onOpenChange`.** A dirty sheet cancels the
   drawer's close and asks "Discard your changes?"; the cancel is what springs a pulled panel
   back. There is no reaching into the library's DOM.
4. **Every sheet fits the keyboard itself.** ADR 0026 has typing sheets follow
   `visualViewport`; other sheets used to rely on Vaul's `repositionInputs`. Now every sheet
   sits on the keyboard, capped 40px below the visible area, and drops the fit once the
   keyboard is gone (#50). `Drawer.VirtualKeyboardProvider` is not used.
5. **Each nested sheet draws its own scrim** (`Backdrop forceRender`), so the sheet below dims
   as it did under Vaul. The sheet below doesn't move: the built sheets didn't, and the phone
   stays as built.

## Rejected alternatives

- **Staying on Vaul.** It works today, but a React, Radix or iOS change would break it with
  no fix coming.
- **Our own sheet on Radix Dialog.** Several hundred lines of gesture code to own, including
  the iOS scroll-versus-drag quirks the drawer libraries already handle.
- **A community fork of Vaul.** Each has one maintainer and little use: the same risk again.
- **`Drawer.VirtualKeyboardProvider`.** It scrolls the sheet body to the field, but our typing
  sheets already follow the visible viewport (ADR 0026), and two fits would fight.
