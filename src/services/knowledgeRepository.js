import { supabase } from "../lib/supabaseClient";

function toNullableNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/* =========================================================
 * KNOWLEDGE DOCUMENTS
 * ======================================================= */

export function mapSupabaseDocumentToHistoryItem(row) {
  return {
    id: row.id,
    documentId: row.document_id,
    sourceName: row.source_name,
    fileName: row.file_name,
    namespace: row.namespace,
    category: row.category,
    tags: row.tags || "",
    fileSize: row.file_size,
    fileType: row.file_type,
    chunks: row.chunks,
    vectors: row.vectors,
    textLength: row.text_length,
    status: row.status,
    uploadedAt: row.uploaded_at || row.created_at,
  };
}

function mapKnowledgeDocumentToPayload(document) {
  return {
    document_id: document.documentId,
    source_name: document.sourceName,
    file_name: document.fileName,
    namespace: document.namespace,
    category: document.category,
    tags: Array.isArray(document.tags)
      ? document.tags.join(",")
      : document.tags || "",
    file_size: document.fileSize || null,
    file_type: document.fileType || null,
    chunks: toNullableNumber(document.chunks),
    vectors: toNullableNumber(document.vectors),
    text_length: toNullableNumber(document.textLength),
    status: document.status || "success",
    uploaded_at: document.uploadedAt || new Date().toISOString(),
  };
}

export async function fetchKnowledgeDocuments() {
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select("*")
    .order("uploaded_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function insertKnowledgeDocument(document) {
  const payload = mapKnowledgeDocumentToPayload(document);

  const { data, error } = await supabase
    .from("knowledge_documents")
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateKnowledgeDocumentByDocumentId(documentId, document) {
  if (!documentId) {
    throw new Error("documentId wajib diisi untuk update knowledge document.");
  }

  const payload = mapKnowledgeDocumentToPayload({
    ...document,
    documentId,
  });

  delete payload.document_id;

  const { data, error } = await supabase
    .from("knowledge_documents")
    .update(payload)
    .eq("document_id", documentId)
    .select()
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error(`Document dengan documentId "${documentId}" tidak ditemukan di Supabase atau belum punya izin update.`);
  }
  return data;
}

export async function deleteKnowledgeDocumentByDocumentId(documentId) {
  if (!documentId) return true;

  const { error } = await supabase
    .from("knowledge_documents")
    .delete()
    .eq("document_id", documentId);

  if (error) throw error;
  return true;
}

export async function updateKnowledgeDocumentStatus(documentId, status) {
  if (!documentId) return null;

  const { data, error } = await supabase
    .from("knowledge_documents")
    .update({ status })
    .eq("document_id", documentId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/* =========================================================
 * ACTIVITY LOGS
 * ======================================================= */

export function mapSupabaseLogToLocalLog(row) {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    detail: row.detail || {},
    userId: row.user_id || null,
    userEmail: row.user_email || null,
    userRole: row.user_role || null,
    createdAt: row.created_at,
  };
}

export async function fetchActivityLogs() {
  const { data, error } = await supabase
    .from("activity_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw error;
  return data || [];
}

export async function insertActivityLog(type, message, detail = {}, actor = {}) {
  const { data, error } = await supabase
    .from("activity_logs")
    .insert({
      type,
      message,
      detail,
      user_id: actor.userId || null,
      user_email: actor.userEmail || null,
      user_role: actor.userRole || null,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/* =========================================================
 * BOT / NAMESPACE
 * ======================================================= */

export function mapSupabaseBotToLocalBot(row) {
  return {
    id: row.id,
    name: row.name,
    namespace: row.namespace,
    channel: row.channel || "",
    status: row.status || "Active",
    description: row.description || "",
    createdAt: row.created_at,
  };
}

export async function fetchBotNamespaces() {
  const { data, error } = await supabase
    .from("bot_namespaces")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function insertBotNamespace(bot) {
  const payload = {
    name: bot.name,
    namespace: bot.namespace,
    channel: bot.channel || "",
    status: bot.status || "Active",
    description: bot.description || "",
  };

  const { data, error } = await supabase
    .from("bot_namespaces")
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateBotNamespace(id, updates) {
  if (!id) {
    throw new Error("Bot namespace id wajib diisi untuk update.");
  }

  const payload = {
    name: updates.name,
    namespace: updates.namespace,
    channel: updates.channel || "",
    status: updates.status || "Active",
    description: updates.description || "",
  };

  const { data, error } = await supabase
    .from("bot_namespaces")
    .update(payload)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteBotNamespace(id) {
  if (!id) return true;

  const { error } = await supabase
    .from("bot_namespaces")
    .delete()
    .eq("id", id);

  if (error) throw error;
  return true;
}

/* =========================================================
 * APP SETTINGS
 * ======================================================= */

const SETTINGS_KEY = "knowledge_manager_settings";

export async function fetchAppSettings() {
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", SETTINGS_KEY)
    .maybeSingle();

  if (error) throw error;
  return data?.value || null;
}

export async function upsertAppSettings(settings) {
  const payload = {
    key: SETTINGS_KEY,
    value: settings || {},
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("app_settings")
    .upsert(payload, { onConflict: "key" })
    .select("value")
    .single();

  if (error) throw error;
  return data?.value || settings || {};
}
