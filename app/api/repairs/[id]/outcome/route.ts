import { requireEditor } from '@/lib/access';
import { recordRepairOutcome } from '@/lib/database';
import { mutationRateLimit } from '@/lib/rate-limit';
import { apiError, parseOutcome, readJsonBody } from '@/lib/validation';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const limited = mutationRateLimit(request);
  if (limited) return limited;
  try {
    const { id } = await context.params;
    const denied = await requireEditor(request, id);
    if (denied) return denied;
    const input = parseOutcome(await readJsonBody(request));
    const repair = await recordRepairOutcome(id, input);
    if (repair === 'conflict')
      return Response.json(
        {
          ok: false,
          error:
            'The saved outcome changed. Your edits are still here. Copy them before reloading to review the latest outcome.',
        },
        { status: 409 },
      );
    if (!repair)
      return Response.json(
        { ok: false, error: 'Repair case not found.' },
        { status: 404 },
      );
    return Response.json({ ok: true, repair });
  } catch (error) {
    return apiError(error);
  }
}
