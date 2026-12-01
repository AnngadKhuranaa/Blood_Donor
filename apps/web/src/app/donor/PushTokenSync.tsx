"use client";

import { useEffect } from "react";
import { syncPushToken } from "@/lib/push";

/** Keeps the server's FCM token current for donors who already allowed notifications. */
export function PushTokenSync() {
  useEffect(() => {
    void syncPushToken();
  }, []);
  return null;
}
