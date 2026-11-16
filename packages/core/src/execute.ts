import {
  type Attempt,
  type ExecuteFailure,
  type ExecuteSuccess,
  type OutboundEmail,
  ProviderSendError,
  type SendExecutor,
} from "./types.ts";

/**
 * Try providers in order. Stop on the first accept.
 *
 * A timeout is treated as retryable, which is what makes failover cover a dead
 * provider. The provider may still have accepted the message. Idempotency keys
 * stop a *client retry* from sending again; they cannot undo a timeout that
 * already left the process. See the README deliverability notes.
 */
export async function executeRoute(
  order: string[],
  email: OutboundEmail,
  executor: SendExecutor,
): Promise<ExecuteSuccess | ExecuteFailure> {
  const attempts: Attempt[] = [];
  let lastError: ProviderSendError | null = null;

  for (const providerId of order) {
    const started = Date.now();
    try {
      const result = await executor.send(providerId, email);
      attempts.push({
        providerId,
        status: "sent",
        providerMessageId: result.providerMessageId,
        durationMs: Date.now() - started,
      });
      return {
        ok: true,
        providerId,
        providerMessageId: result.providerMessageId,
        messageIds: result.messageIds?.length
          ? result.messageIds
          : [result.providerMessageId],
        attempts,
        syntheticEvents: result.syntheticEvents ?? [],
      };
    } catch (error) {
      const mapped =
        error instanceof ProviderSendError
          ? error
          : new ProviderSendError(
              error instanceof Error ? error.message : "send failed",
              providerId,
              false,
              "permanent",
            );
      attempts.push({
        providerId,
        status: "failed",
        retryable: mapped.retryable,
        kind: mapped.kind,
        statusCode: mapped.status,
        error: mapped.message,
        durationMs: Date.now() - started,
      });
      lastError = mapped;
      if (!mapped.retryable) break;
    }
  }

  return { ok: false, attempts, error: lastError };
}
