"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import NotificationService from "../services/notification-service";

export default function ProfileNotifications() {
  const searchParams = useSearchParams();
  const saved = searchParams.get("saved");
  const error = searchParams.get("error");

  useEffect(() => {
    if (saved !== "1" && !error) return;

    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);

      if (
        url.pathname !== "/profile" ||
        url.searchParams.get("saved") !== saved ||
        url.searchParams.get("error") !== error
      ) {
        return;
      }

      if (error === "demo") {
        NotificationService(
          "Demo accounts cannot be edited.",
          "warning"
        );
      } else if (error === "invalid") {
        NotificationService(
          "Please check your profile information and try again.",
          "warning"
        );
      } else if (error) {
        NotificationService(
          "Unable to save your changes right now.",
          "error"
        );
      } else if (saved === "1") {
        NotificationService(
          "Your profile has been updated successfully.",
          "success"
        );
      }

      url.searchParams.delete("saved");
      url.searchParams.delete("error");

      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash
      );
    }, 0);

    return () => window.clearTimeout(timer);
  }, [saved, error]);

  return null;
}