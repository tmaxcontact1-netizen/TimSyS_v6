FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY cp_sat_model.py cp_sat_service.py ./
USER 65532:65532
EXPOSE 8080
CMD ["python", "cp_sat_service.py"]
