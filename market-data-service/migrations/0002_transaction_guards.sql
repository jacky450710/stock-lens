-- Ephemeral SQL assertions inside one atomic D1 batch. Empty outside transactions.
-- No market data or authentication material is stored here.
CREATE TABLE transaction_guards (
  slot INTEGER PRIMARY KEY CHECK(slot = 1),
  lease_valid INTEGER NOT NULL CONSTRAINT lease_fence CHECK(lease_valid = 1),
  write_valid INTEGER NOT NULL CONSTRAINT state_write_count CHECK(write_valid = 1)
);
