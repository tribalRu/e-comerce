// GET    /api/admin/payment-accounts/[id]/image — своя картинка карты
// POST   /api/admin/payment-accounts/[id]/image — загрузить/заменить картинку
// DELETE /api/admin/payment-accounts/[id]/image — вернуть референсную картинку

import { NextResponse, type NextRequest } from "next/server";
import { adminFailure, adminReadGuard, adminWriteGuard } from "@/lib/route-helpers";
import {
  clearPaymentAccountImage,
  getPaymentAccountImage,
  setPaymentAccountImage,
} from "@/lib/payment-accounts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const image = await getPaymentAccountImage(id);
    if (!image) {
      return NextResponse.json({ error: "Картинка не найдена" }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.contentType,
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    return adminFailure(error, "GET /api/admin/payment-accounts/[id]/image");
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  try {
    const formData = await request.formData().catch(() => null);
    const entry = formData?.get("file");
    if (!entry || typeof entry === "string") {
      return NextResponse.json({ error: "Файл картинки не передан" }, { status: 400 });
    }
    const { id } = await context.params;
    const account = await setPaymentAccountImage(id, entry as File);
    return NextResponse.json({ account });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/payment-accounts/[id]/image");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const account = await clearPaymentAccountImage(id);
    return NextResponse.json({ account });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/payment-accounts/[id]/image");
  }
}
