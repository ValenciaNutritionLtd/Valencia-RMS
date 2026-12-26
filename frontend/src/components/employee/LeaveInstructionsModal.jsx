import { X } from "lucide-react";

const LeaveInstructionsModal = ({
  open,
  onClose,
}) => {
  if (!open) {
    return null;
  }

  return (
    <div
      style={styles.overlay}
      onClick={onClose}
    >
      <div
        style={styles.modal}
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <button
          type="button"
          style={styles.closeBtn}
          onClick={onClose}
        >
          <X size={20} />
        </button>

        <h2 style={styles.title}>
          Leave Instructions
        </h2>

        <p style={styles.subtitle}>
          Please review these rules
          before submitting a leave
          request.
        </p>

        <div style={styles.rules}>
          <div style={styles.rule}>
            <strong>Casual Leave (CL)</strong>
            <ul style={styles.list}>
              <li>Full-day or half-day leave from today onwards.</li>
              <li>For 3 or more leave days, apply at least 15 days in advance.</li>
            </ul>
          </div>

          <div style={styles.rule}>
            <strong>Privileged Leave (PL)</strong>
            <ul style={styles.list}>
              <li>Full-day leave only, subject to available earned balance.</li>
              <li>For 1–2 days, apply at least 1 day in advance.</li>
              <li>For 3 or more leave days, apply at least 15 days in advance.</li>
            </ul>
          </div>

          <div style={styles.rule}>
            <strong>10-Day Gap Rule</strong>
            <span>After taking 3 or more days of CL or PL:</span>
            <ul style={styles.list}>
              <li>Full-day CL and PL are not allowed for the next 10 days, starting the day after the leave ends.</li>
              <li>Half-day CL, Sick, Festival and Unpaid Leave are allowed under their existing rules.</li>
              <li>You can apply in advance for dates after the gap, subject to notice rules.</li>
              <li>Pending and approved applications count. Rejected or reverted applications do not.</li>
            </ul>
          </div>

          <div style={styles.rule}>
            <strong>Sick Leave (SL)</strong>
            <ul style={styles.list}>
              <li>Apply as soon as possible.</li>
              <li>Medical proof is required for more than one consecutive sick day.</li>
              <li>Half-day Sick Leave is allowed only for today.</li>
            </ul>
          </div>

          <div style={styles.rule}>
            <strong>Festival Leave</strong>
            <span>Apply from the available festival holidays listed in the Holiday Calendar. Fixed company holidays are automatic.</span>
          </div>

          <div style={styles.rule}>
            <strong>Attendance</strong>
            <ul style={styles.list}>
              <li>After 11:00 AM — Late.</li>
              <li>After 12:00 PM — Half Day.</li>
            </ul>
          </div>

          <div style={styles.rule}>
            <strong>Approval &amp; Absence</strong>
            <ul style={styles.list}>
              <li>Leave is valid only after approval.</li>
              <li>Unapproved absence may result in Loss of Pay (LOP).</li>
            </ul>
          </div>
        </div>

        <p style={styles.note}>
          All advance notice periods and the 10-day gap are calculated using calendar days.
        </p>

        <button
          type="button"
          style={styles.doneBtn}
          onClick={onClose}
        >
          Got It
        </button>
      </div>
    </div>
  );
};

const styles = {
  overlay: {
    position: "fixed",

    inset: 0,

    background:
      "rgba(15,23,42,0.52)",

    zIndex: 30000,

    display: "flex",

    alignItems: "center",

    justifyContent: "center",

    padding: "20px",
  },

  modal: {
    width:
      "min(580px, 95vw)",

    maxHeight: "88vh",

    overflowY: "auto",

    background: "#ffffff",

    borderRadius: "24px",

    padding: "28px",

    position: "relative",

    boxShadow:
      "0 28px 80px rgba(15,23,42,0.3)",
  },

  closeBtn: {
    position: "absolute",

    right: "20px",

    top: "20px",

    width: "40px",

    height: "40px",

    border: 0,

    borderRadius: "12px",

    background: "#111827",

    color: "#ffffff",

    display: "grid",

    placeItems: "center",

    cursor: "pointer",
  },

  title: {
    margin:
      "0 52px 7px 0",

    color: "#111827",

    fontSize: "27px",

    fontWeight: 900,
  },

  subtitle: {
    margin: "0 0 20px",

    color: "#64748b",

    fontSize: "14px",
  },

  rules: {
    display: "grid",

    gap: "10px",
  },

  rule: {
    display: "grid",

    gap: "4px",

    padding: "13px 14px",

    border:
      "1px solid #e2e8f0",

    borderRadius: "14px",

    background: "#f8fafc",

    color: "#475569",

    fontSize: "13px",

    lineHeight: 1.5,
  },

  list: {
    margin: 0,
    paddingLeft: "18px",
  },

  note: {
    margin: "12px 0 0",
    fontSize: "12px",
    color: "#64748b",
    lineHeight: 1.5,
  },

  doneBtn: {
    width: "100%",

    height: "46px",

    marginTop: "18px",

    border: 0,

    borderRadius: "13px",

    background: "#ff5733",

    color: "#ffffff",

    fontWeight: 900,

    cursor: "pointer",
  },
};

export default LeaveInstructionsModal;