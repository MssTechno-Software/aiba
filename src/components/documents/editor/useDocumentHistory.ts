import { useCallback, useRef, useState } from "react";

import type { DocContent } from "~/lib/document-content";

type HistoryState<T> = {
	past: T[];
	present: T;
	future: T[];
};

const MAX_HISTORY = 200;
/** Keystrokes in the same field within this window form one undo step. */
const TYPING_GROUP_MS = 1200;

/**
 * Editor state (the document content, or a larger state that contains it)
 * with undo / redo.
 *
 * `change(updater, group)`: changes with the same `group` (e.g. typing in one
 * field) made in quick succession are merged into a single undo step.
 */
export function useDocumentHistory<T = DocContent>(initial: T) {
	const [state, setState] = useState<HistoryState<T>>({ past: [], present: initial, future: [] });
	// Decided outside the state updater, so React's double-invoked updaters
	// (StrictMode) cannot change how steps are grouped.
	const lastChange = useRef<{ group?: string; at: number }>({ at: 0 });

	const change = useCallback((updater: (current: T) => T, group?: string) => {
		const now = Date.now();
		const merge =
			!!group && lastChange.current.group === group && now - lastChange.current.at < TYPING_GROUP_MS;
		lastChange.current = { group, at: now };

		setState((prev) => {
			const next = updater(prev.present);
			if (next === prev.present) return prev;
			return {
				past: merge ? prev.past : [...prev.past, prev.present].slice(-MAX_HISTORY),
				present: next,
				future: [],
			};
		});
	}, []);

	const undo = useCallback(() => {
		lastChange.current = { at: 0 };
		setState((prev) =>
			prev.past.length
				? {
						past: prev.past.slice(0, -1),
						present: prev.past[prev.past.length - 1],
						future: [prev.present, ...prev.future],
					}
				: prev,
		);
	}, []);

	const redo = useCallback(() => {
		lastChange.current = { at: 0 };
		setState((prev) =>
			prev.future.length
				? {
						past: [...prev.past, prev.present],
						present: prev.future[0],
						future: prev.future.slice(1),
					}
				: prev,
		);
	}, []);

	return {
		content: state.present,
		change,
		undo,
		redo,
		canUndo: state.past.length > 0,
		canRedo: state.future.length > 0,
	};
}
