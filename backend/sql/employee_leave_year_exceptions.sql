-- Apply this schema migration before deploying the backend that reads it.
-- No existing user, leave application, adjustment, or attendance records are modified.
CREATE TABLE IF NOT EXISTS employee_leave_year_exceptions (
    employee_id INT UNSIGNED NOT NULL,
    paid_leave_disabled_from_year SMALLINT UNSIGNED NULL,
    pl_carry_reset_year SMALLINT UNSIGNED NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (employee_id)
) ENGINE=InnoDB;
