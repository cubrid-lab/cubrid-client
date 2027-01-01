.PHONY: try csql docker-down

# Local CUBRID in Docker. CUBRID_TEST_PORT and CUBRID_VERSION choose the port and the image.
CUBRID_TEST_PORT ?= 33000
LAB_COMPOSE = CUBRID_TEST_PORT=$(CUBRID_TEST_PORT) docker compose
CSQL = $(LAB_COMPOSE) exec -T --user cubrid cubrid csql -u dba testdb
# Pass SQL on as typed: without $(value) and unexport, Make would expand "$(...)" in the
# statement and could run it as a command on this machine.
export LAB_SQL = $(value SQL)
unexport SQL

try: ## Start CUBRID in Docker, wait until it answers and run a first query
	$(LAB_COMPOSE) up -d --wait
	@$(CSQL) -c "SELECT VERSION()"

csql: ## Open CUBRID's own SQL shell, or run one statement with SQL="..."
ifdef SQL
	@$(CSQL) -c "$$LAB_SQL"
else
	@$(LAB_COMPOSE) exec --user cubrid cubrid csql -u dba testdb
endif

docker-down: ## Stop CUBRID and keep the data
	$(LAB_COMPOSE) down
