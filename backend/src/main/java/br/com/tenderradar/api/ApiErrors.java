package br.com.tenderradar.api;

import br.com.tenderradar.ingestion.IngestionService;
import br.com.tenderradar.ingestion.TenderSourceClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
class ApiErrors {
    private static final Logger log = LoggerFactory.getLogger(ApiErrors.class);

    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail badInput(IllegalArgumentException error) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, error.getMessage());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail invalidBody(MethodArgumentNotValidException error) {
        String summary = error.getBindingResult().getFieldErrors().stream()
                .map(field -> field.getField() + " " + field.getDefaultMessage()).distinct()
                .reduce((left, right) -> left + ", " + right).orElse("Corpo da requisição inválido.");
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, summary);
    }

    @ExceptionHandler(IngestionService.Busy.class)
    ProblemDetail busy() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Uma coleta já está em andamento.");
    }

    @ExceptionHandler(AmqpException.class)
    ProblemDetail brokerUnavailable(AmqpException error) {
        log.warn("Falha de mensageria em operação solicitada pela API", error);
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "O RabbitMQ não confirmou a operação. Tente novamente.");
    }

    @ExceptionHandler(TenderSourceClient.UpstreamUnavailable.class)
    ProblemDetail sourceUnavailable(TenderSourceClient.UpstreamUnavailable error) {
        log.warn("Falha na consulta à fonte de editais", error);
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_GATEWAY, error.getMessage());
    }
}
