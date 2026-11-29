import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";

afterEach(cleanup);

describe("AlertDialogContent", () => {
  it("spreads props onto the popup element", () => {
    render(
      <AlertDialog open>
        <AlertDialogContent
          aria-describedby="confirm-dialog-description"
          data-testid="confirm-dialog"
          id="confirm-dialog-popup"
        >
          <AlertDialogHeader>
            <AlertDialogTitle id="confirm-dialog-title">
              Delete this chat?
            </AlertDialogTitle>
            <AlertDialogDescription id="confirm-dialog-description">
              The chat and its messages will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the chat</AlertDialogCancel>
            <AlertDialogAction>Delete the chat</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );

    const popup = screen.getByTestId("confirm-dialog");

    expect(popup.dataset.slot).toBe("alert-dialog-content");
    expect(popup.id).toBe("confirm-dialog-popup");
    expect(popup.getAttribute("aria-describedby")).toBe(
      "confirm-dialog-description"
    );
  });
});
