type ActionSuccess = {
  ok: true;
  changed: boolean;
  message?: string;
  link?: { to: string; label: string };
};

export type ActionFailure = { ok: false; changed: boolean; error: string };
export type ActionResult<Payload extends object = object> = (ActionSuccess & Payload) | ActionFailure;

export function actionFailed(error: string, changed = false): ActionFailure {
  return { ok: false, changed, error };
}
