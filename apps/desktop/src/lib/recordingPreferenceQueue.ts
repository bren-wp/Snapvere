// Snapvere by Brendigo
import { ipc } from "./ipc";
import { createSettingWriteQueue } from "../windows/settings/settingWriteQueue";

// One queue for the integrated Settings and Recording Profiles workspaces.
export const embeddedSettingsWriter = createSettingWriteQueue(
  (key, value) => ipc.setCaptureRecordingSetting(key, value),
);
