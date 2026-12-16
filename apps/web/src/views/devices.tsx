// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The 端末 screen: the browsers and working servers registered with the Gasho server, the registration code, and the
// updates of the Gasho server, gasho-web and each working server's gasho-daemon (4rtofl/Gasho.Epic#337), in the form of
// views/devices-cards.tsx.
import { useCallback, useEffect, useState } from "react";
import type { DeviceInfo } from "@gasho/protocol";
import { useDeviceUpdates } from "@/components/daemon-updates";
import { errorText, listDevices } from "@/lib/api";
import { useAppState } from "@/lib/store";
import { DevicesCards } from "@/views/devices-cards";

/** The devices registered with the Gasho server, as GET /api/devices lists them, read again by `reload`. */
export interface DeviceList {
  /** Undefined until first read: the list is not "none" before then, nor when reading it failed. */
  devices: DeviceInfo[] | undefined;
  error: string | undefined;
  setError: (error: string | undefined) => void;
  reload: () => Promise<void>;
}

function useDeviceList(): DeviceList {
  const { machines, connected } = useAppState();
  const [devices, setDevices] = useState<DeviceInfo[]>();
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    try {
      setDevices(await listDevices());
      setError(undefined);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  // Read again as working servers come and go, and as the page connects to the Gasho server again.
  useEffect(() => {
    void reload();
  }, [reload, machines.length, connected]);
  return { devices, error, setError, reload };
}

export function DevicesView() {
  const updates = useDeviceUpdates();
  const list = useDeviceList();
  return <DevicesCards list={list} updates={updates} />;
}
