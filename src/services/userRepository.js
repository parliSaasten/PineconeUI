import { supabase } from "../lib/supabaseClient";

export async function fetchUserProfiles() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, status, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function updateUserProfile(userId, updates) {
  if (!userId) {
    throw new Error("User ID wajib diisi.");
  }

  const payload = {
    role: updates.role,
    status: updates.status,
    full_name: updates.full_name || "",
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("profiles")
    .update(payload)
    .eq("id", userId)
    .select("id, email, full_name, role, status, created_at, updated_at")
    .single();

  if (error) throw error;
  return data;
}