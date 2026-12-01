package br.com.tenderradar;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableScheduling
@SpringBootApplication
public class TenderRadarApplication {
    public static void main(String[] args) {
        SpringApplication.run(TenderRadarApplication.class, args);
    }
}
