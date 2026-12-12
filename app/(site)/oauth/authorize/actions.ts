"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { TOOL_MODES } from "@/db/schema";
import { requireActionUser } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { approveAuthorization, checkAuthorizationRequest, clientRedirect } from "@/lib/mcp/oauth";
import { serviceScopesSchema } from "@/lib/service-scopes";
import { siteUrl } from "@/lib/site";
import { AUTHORIZE_PARAMS } from "./params";

/** Allow or deny from the consent page. The request is validated again, since the form can be replayed. */
export async function decideAuthorization(formData: FormData) {
  const user = await requireActionUser();
  const origin = new URL(await siteUrl()).origin;
  const params = Object.fromEntries(AUTHORIZE_PARAMS.map((name) => [name, formData.get(name)?.toString() || undefined]));
  const check = await checkAuthorizationRequest(params, origin);
  if (!check.ok) {
    if (!check.redirectUri) throw new Error("NOT_FOUND");
    redirect(clientRedirect(check.redirectUri, { error: check.error, error_description: check.message }, check.state, origin));
  }

  const { request } = check;
  if (formData.get("decision") !== "allow") {
    redirect(clientRedirect(request.redirectUri, { error: "access_denied", error_description: "Access was declined." }, request.state, origin));
  }
  const scopes = serviceScopesSchema(await getT()).parse(formData.getAll("services").map(String));
  // Saved on the grant, so tools/list follows the choice: search mode lists only search_tools, read_tool and use_tool.
  const toolMode = z.enum(TOOL_MODES).nullable().catch(null).parse(formData.get("tool-mode"));
  const code = await approveAuthorization(user.id, request, scopes, toolMode);
  redirect(clientRedirect(request.redirectUri, { code }, request.state, origin));
}
