import type { DevicesView, RemoteHost } from "@agentherd/host/api";
import { errorText, host, useApp } from "../store";
import { deviceProblem } from "./device-texts";

/**
 * Asks the host to change something about the devices and shows the view it returns.
 * @returns What went wrong, in words for the owner, or undefined.
 */
export async function changeDevices(
  run: (h: RemoteHost) => Promise<DevicesView>,
): Promise<string | undefined> {
  try {
    useApp.setState({ devices: await run(host()) });
    return undefined;
  } catch (error) {
    return deviceProblem(errorText(error));
  }
}
