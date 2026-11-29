import type { ConstraintView } from "../../../shared/api.ts";
import { useConstraint } from "../../hooks/useLearning.ts";

export interface ConstraintAction {
  label: string;
  status: "confirmed" | "rejected";
}

export function ConstraintRow({
  constraint,
  actions,
}: {
  constraint: ConstraintView;
  actions: ConstraintAction[];
}) {
  const save = useConstraint();

  return (
    <div className="constraint">
      <div className="constraint-text">
        <div>{constraint.text}</div>
        <div className="constraint-note">your note: “{constraint.note}”</div>
      </div>
      {actions.map((action) => (
        <button
          key={action.status}
          type="button"
          className="ghost"
          disabled={save.isPending}
          onClick={() => save.mutate({ id: constraint.id, status: action.status })}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
