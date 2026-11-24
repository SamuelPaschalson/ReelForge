import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createProject } from "../api.js";

// Create a project and route to it. Shared by the workspace home + marketing hero.
export function useCreateProject() {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function create(payload) {
    setSubmitting(true);
    setError(null);
    try {
      const { id } = await createProject(payload);
      navigate(`/projects/${id}`);
    } catch (e) {
      setError(e.message || "Could not start the job.");
    } finally {
      setSubmitting(false);
    }
  }
  return { create, submitting, error };
}
