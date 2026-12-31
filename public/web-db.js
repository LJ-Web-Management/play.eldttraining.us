/* On play.eldttraining.us the game talks to our own API. This gives it the same small
   interface it uses inside Claude, so one game file runs in both places. */
if (!window.claude) {
	const KEY = "backhaul.key";
	let key = "";
	try {
		key = localStorage.getItem(KEY) || "";
	} catch {}
	if (!/^[a-f0-9]{64}$/.test(key)) {
		key = [...crypto.getRandomValues(new Uint8Array(32))]
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");
		try {
			localStorage.setItem(KEY, key);
		} catch {}
	}
	const api = async (path, body) => {
		const r = await fetch("/api/" + path, {
			method: body ? "POST" : "GET",
			headers: {
				authorization: "Bearer " + key,
				...(body && { "content-type": "application/json" }),
			},
			body: body && JSON.stringify(body),
		});
		if (r.status === 404) return null;
		if (!r.ok) throw new Error("Request failed: " + r.status);
		return r.json();
	};
	const snap = (id, v) => ({ id, exists: Boolean(v), data: () => v });
	const live = new Set();
	const refresh = () => live.forEach((f) => f());
	const pending = {}; // replays waiting for the time they belong to
	const doc = (path) => {
		const [kind, id, , yard] = path.split("/");
		return {
			async get() {
				if (kind === "ghosts") {
					const g = await api(`ghost/${yard}/${id}`);
					return snap(id, g && { ...g, rec: g.rec.map((p) => ({ p })) });
				}
				const me = await api("me");
				return snap(id, me?.joined ? { name: me.name } : undefined);
			},
			async set(v) {
				if (kind === "ghosts") pending[yard] = v;
				else if (kind === "signups") await api("join", { name: v.name, email: v.email });
			},
			async update(v) {
				const f = Object.keys(v).find((k) => /^y\d+$/.test(k));
				if (f && pending[f.slice(1)]) {
					const n = f.slice(1),
						g = pending[n];
					await api("run", { yard: +n, t: g.t, sub: g.sub, rec: g.rec.map((r) => r.p) });
					delete pending[n];
				} else if (kind === "runs" && v.name) await api("name", { name: v.name });
				refresh();
			},
		};
	};
	const collection = () => {
		let field = "";
		const q = {
			where: (f) => ((field = f), q),
			orderBy: () => q,
			limit: () => q,
			onSnapshot(next, error) {
				let on = true,
					seen = false;
				const load = async () => {
					try {
						const { rows } = await api("board/" + field.slice(1));
						seen = true;
						if (on)
							next({
								metadata: { fromCache: false },
								docs: rows.map((r) => snap(r.id, { name: r.name, [field]: r.t })),
							});
					} catch (e) {
						if (on && !seen) error?.(e);
					}
				};
				live.add(load);
				load();
				const timer = setInterval(() => !document.hidden && load(), 30000);
				return () => {
					on = false;
					live.delete(load);
					clearInterval(timer);
				};
			},
		};
		return q;
	};
	const downloads = {
		async save({ filename, data }) {
			const a = document.createElement("a");
			a.href = URL.createObjectURL(data);
			a.download = filename;
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
		},
	};
	const parts = {
		db: { doc, collection },
		user: { id: async () => (await api("me"))?.id ?? null },
		downloads,
	};
	window.claude = { use: async (name) => parts[name] ?? null };
}
