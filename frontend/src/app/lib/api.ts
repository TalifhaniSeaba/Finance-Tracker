const BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export async function apiFetch<T>(
    endpoint: string,
    options?: RequestInit
): Promise<T> {
    const accessToken = typeof window !== "undefined"
        ? localStorage.getItem("access_token")
        : null;

    const response = await fetch(`${BASE_URL}${endpoint}`, {
        headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            ...(options?.headers || {}),
        },
        ...options,
    });

    if (response.status === 204) {
        return undefined as T;
    }

    const rawText = await response.text();
    let data: unknown = undefined;

    if (rawText.trim()) {
        try {
            data = JSON.parse(rawText);
        } catch {
            if (!response.ok) {
                throw new Error("Unable to complete your request. Please try again.");
            }
            return undefined as T;
        }
    }

    if (!response.ok) {
        const parsed = data as { error?: string; message?: string } | undefined;
        throw new Error(parsed?.error || parsed?.message || "Something went wrong. Please try again.");
    }

    return data as T;
}
